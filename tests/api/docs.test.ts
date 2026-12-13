import { describe, it, expect } from "vitest";
import { GET } from "@/app/api/docs/route";
import { makeRequest } from "./test-helpers";
import openApiDocument from "../../docs/openapi.json";

describe("GET /api/docs", () => {
  it("sert la spécification OpenAPI sans session (documentation publique)", async () => {
    const res = await GET(makeRequest("http://localhost/api/docs"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.openapi).toBe("3.1.0");
    expect(body.info.title).toBe(openApiDocument.info.title);
  });

  it("le document est celui généré depuis le code (mêmes chemins)", async () => {
    const res = await GET(makeRequest("http://localhost/api/docs"));
    const body = await res.json();

    expect(Object.keys(body.paths).sort()).toEqual(Object.keys(openApiDocument.paths).sort());
    expect(body.paths["/api/health"]).toBeDefined();
  });
});
