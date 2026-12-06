import { describe, expect, it, vi } from "vitest";
import {
    EMECEF_DEFAULT_BASE_URL,
    buildInvoiceBody,
    checkEmecefToken,
    confirmInvoice,
    createInvoice,
    decodeTokenExpiry,
    mapPaymentMethod,
    resolveEmecefBaseUrl,
    type EmecefCredentials,
    type EmecefInvoiceRequest,
} from "@/lib/finance/emecef/adapter";

/**
 * Adaptateur e-MECeF (DGI du Bénin). L'API réelle n'est JAMAIS appelée : `fetch`
 * est simulé. Les formes de requête et de réponse viennent de sources
 * secondaires (voir docs/adr/0015-facture-normalisee-emecef.md) : chaque test
 * décrit ce que l'adaptateur envoie et comment il lit la réponse, de sorte
 * qu'un écart constaté à la recette se corrige à un seul endroit.
 */
const creds: EmecefCredentials = { ifu: "3201234567890", token: "jeton-de-test.partie2.partie3" };

const request: EmecefInvoiceRequest = {
    type: "FV",
    itemName: "Scolarité 2026-2027",
    amount: 150000,
    taxGroup: "A",
    paymentMode: "CASH",
    operatorName: "Comptabilité",
};

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("construction de la facture", () => {
    it("une facture de vente : IFU, type FV, une ligne au montant payé, mode de paiement, opérateur", () => {
        const body = buildInvoiceBody(creds.ifu, request);
        expect(body).toEqual({
            ifu: "3201234567890",
            type: "FV",
            items: [{ name: "Scolarité 2026-2027", price: 150000, quantity: 1, taxGroup: "A" }],
            operator: { name: "Comptabilité" },
            payment: [{ name: "ESPECES", amount: 150000 }],
        });
        expect(body).not.toHaveProperty("reference");
    });

    it("une facture d'avoir référence la facture d'origine et porte un montant positif", () => {
        const body = buildInvoiceBody(creds.ifu, { ...request, type: "FA", amount: -20000, reference: "CODE-ORIGINE" });
        expect(body.type).toBe("FA");
        expect(body.reference).toBe("CODE-ORIGINE");
        expect(body.items[0].price).toBe(20000);
        expect(body.payment[0].amount).toBe(20000);
    });

    it("refuse une facture d'avoir sans référence, et un montant nul ou non entier", () => {
        expect(() => buildInvoiceBody(creds.ifu, { ...request, type: "FA" })).toThrow(/référence/);
        expect(() => buildInvoiceBody(creds.ifu, { ...request, amount: 0 })).toThrow(/montant/);
        expect(() => buildInvoiceBody(creds.ifu, { ...request, amount: 10.5 })).toThrow(/montant/);
    });

    it("traduit chaque mode de paiement d'EduPilot", () => {
        expect(mapPaymentMethod("CASH")).toBe("ESPECES");
        expect(mapPaymentMethod("MOBILE_MONEY_MTN")).toBe("MOBILEMONEY");
        expect(mapPaymentMethod("MOBILE_MONEY_MOOV")).toBe("MOBILEMONEY");
        expect(mapPaymentMethod("BANK_TRANSFER")).toBe("VIREMENT");
        expect(mapPaymentMethod("CHECK")).toBe("CHEQUES");
        expect(mapPaymentMethod("OTHER")).toBe("AUTRE");
        expect(mapPaymentMethod("INCONNU")).toBe("AUTRE");
    });
});

describe("création de la facture", () => {
    it("envoie le jeton en en-tête Bearer, le corps JSON, et lit l'identifiant renvoyé", async () => {
        const fetchMock = vi.fn(async () => jsonResponse({ uid: "uid-123", total: 150000 }));
        const result = await createInvoice(creds, request, fetchMock as unknown as typeof fetch);

        expect(result).toEqual({ ok: true, data: { uid: "uid-123" } });
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe(`${EMECEF_DEFAULT_BASE_URL}/invoice`);
        expect(init.method).toBe("POST");
        const headers = new Headers(init.headers);
        expect(headers.get("authorization")).toBe(`Bearer ${creds.token}`);
        expect(headers.get("content-type")).toBe("application/json");
        expect(JSON.parse(String(init.body)).ifu).toBe(creds.ifu);
    });

    it("jeton refusé (401) : erreur d'autorisation, sans nouvel essai automatique", async () => {
        const result = await createInvoice(creds, request, (async () => jsonResponse({ message: "Unauthorized" }, 401)) as unknown as typeof fetch);
        expect(result).toMatchObject({ ok: false, kind: "unauthorized", status: 401 });
    });

    it("demande refusée par la DGI (400) : rejet définitif, message conservé sans le jeton", async () => {
        const result = await createInvoice(
            creds,
            request,
            (async () => jsonResponse({ errorCode: 5, errorDesc: `IFU inconnu ${creds.token}` }, 400)) as unknown as typeof fetch,
        );
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.kind).toBe("rejected");
            expect(result.message).toContain("IFU inconnu");
            expect(result.message).not.toContain(creds.token);
        }
    });

    it("DGI injoignable, expiration ou erreur serveur : erreur transitoire (nouvel essai)", async () => {
        const network = await createInvoice(creds, request, (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch);
        expect(network).toMatchObject({ ok: false, kind: "transient" });

        const server = await createInvoice(creds, request, (async () => jsonResponse({}, 503)) as unknown as typeof fetch);
        expect(server).toMatchObject({ ok: false, kind: "transient", status: 503 });

        const limited = await createInvoice(creds, request, (async () => jsonResponse({}, 429)) as unknown as typeof fetch);
        expect(limited).toMatchObject({ ok: false, kind: "transient", status: 429 });

        const timeout = await createInvoice(creds, request, (async () => { throw new DOMException("délai dépassé", "TimeoutError"); }) as unknown as typeof fetch);
        expect(timeout).toMatchObject({ ok: false, kind: "transient" });
    });

    it("réponse sans identifiant : réponse invalide, jamais inventée", async () => {
        const result = await createInvoice(creds, request, (async () => jsonResponse({ total: 1 })) as unknown as typeof fetch);
        expect(result).toMatchObject({ ok: false, kind: "invalid-response" });
        const notJson = await createInvoice(creds, request, (async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch);
        expect(notJson).toMatchObject({ ok: false, kind: "invalid-response" });
    });
});

describe("confirmation de la facture", () => {
    it("lit code MECeF/DGI, NIM, compteurs, date et QR", async () => {
        const fetchMock = vi.fn(async () =>
            jsonResponse({
                codeMECeFDGI: "ABCD-1234-EFGH-5678",
                nim: "NIM0001",
                counters: "12/15 FV",
                dateTime: "06/12/2026 10:30:00",
                qrCode: "F;NIM0001;ABCD;3201234567890;20261206103000",
            }),
        );
        const result = await confirmInvoice(creds, "uid-123", fetchMock as unknown as typeof fetch);

        expect(result).toEqual({
            ok: true,
            data: {
                codeMecef: "ABCD-1234-EFGH-5678",
                nim: "NIM0001",
                counters: "12/15 FV",
                dgiDateTime: "06/12/2026 10:30:00",
                qrCode: "F;NIM0001;ABCD;3201234567890;20261206103000",
            },
        });
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe(`${EMECEF_DEFAULT_BASE_URL}/invoice/uid-123/confirm`);
        expect(init.method).toBe("PUT");
    });

    it("l'identifiant est encodé dans l'adresse (aucune injection de chemin)", async () => {
        const fetchMock = vi.fn(async () => jsonResponse({}, 404));
        await confirmInvoice(creds, "../../admin?x=1", fetchMock as unknown as typeof fetch);
        const [url] = fetchMock.mock.calls[0] as unknown as [string];
        expect(url).toBe(`${EMECEF_DEFAULT_BASE_URL}/invoice/..%2F..%2Fadmin%3Fx%3D1/confirm`);
    });

    it("réponse sans code MECeF : réponse invalide (la facture n'est jamais déclarée confirmée)", async () => {
        const result = await confirmInvoice(creds, "uid-123", (async () => jsonResponse({ nim: "N" })) as unknown as typeof fetch);
        expect(result).toMatchObject({ ok: false, kind: "invalid-response" });
    });
});

describe("test du jeton", () => {
    it("jeton valide : état lu, jeton refusé : « invalid », DGI coupée : « unreachable »", async () => {
        expect(await checkEmecefToken(creds, (async () => jsonResponse({ status: true })) as unknown as typeof fetch)).toBe("valid");
        expect(await checkEmecefToken(creds, (async () => jsonResponse({}, 401)) as unknown as typeof fetch)).toBe("invalid");
        expect(await checkEmecefToken(creds, (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch)).toBe("unreachable");
    });
});

describe("adresse de l'API et jeton", () => {
    it("adresse par défaut ; une adresse de remplacement doit être en https sur impots.bj", () => {
        expect(resolveEmecefBaseUrl({})).toBe(EMECEF_DEFAULT_BASE_URL);
        expect(resolveEmecefBaseUrl({ EMECEF_API_BASE_URL: "https://test.impots.bj/api/" })).toBe("https://test.impots.bj/api");
        expect(resolveEmecefBaseUrl({ EMECEF_API_BASE_URL: "http://developer.impots.bj/api" })).toBe(EMECEF_DEFAULT_BASE_URL);
        expect(resolveEmecefBaseUrl({ EMECEF_API_BASE_URL: "https://impots.bj.pirate.example/api" })).toBe(EMECEF_DEFAULT_BASE_URL);
    });

    it("lit la date d'expiration (champ standard exp) d'un jeton JWT, sinon null", () => {
        const payload = Buffer.from(JSON.stringify({ exp: 1893456000 })).toString("base64url");
        expect(decodeTokenExpiry(`entete.${payload}.signature`)?.toISOString()).toBe("2030-01-01T00:00:00.000Z");
        expect(decodeTokenExpiry("pas-un-jwt")).toBeNull();
        expect(decodeTokenExpiry(`entete.${Buffer.from("{}").toString("base64url")}.s`)).toBeNull();
    });
});
