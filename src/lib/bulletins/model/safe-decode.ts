/**
 * Décompression bornée des flux d'un PDF déposé. Un flux Flate de quelques Mo peut se décompresser en
 * plusieurs Go (« bombe ») : on décompresse avec un plafond de taille de sortie, par flux et au total, et
 * on refuse clairement au-delà. `inflateSync` s'arrête dès que le plafond est dépassé : ni mémoire ni
 * temps démesurés.
 */
import { inflateSync } from "node:zlib";
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFStream, decodePDFRawStream } from "pdf-lib";

export class UnsafePdfError extends Error {
    constructor(message = "Ce PDF se décompresse en une taille démesurée : il ne peut pas servir de modèle. Enregistrez-le de nouveau depuis Word ou Excel.") {
        super(message);
    }
}

export const MAX_STREAM_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
/** Taille maximale (compressée) d'un flux à filtre inhabituel qu'on accepte de décoder avec pdf-lib. */
const MAX_UNCOMMON_RAW = 2 * 1024 * 1024;

export class DecodeBudget {
    used = 0;
    constructor(readonly total = MAX_TOTAL_BYTES) {}
    take(bytes: number) {
        this.used += bytes;
        if (this.used > this.total) throw new UnsafePdfError();
    }
}

function filterNames(stream: PDFRawStream): string[] {
    const filter = stream.dict.lookup(PDFName.of("Filter"));
    if (!filter) return [];
    if (filter instanceof PDFName) return [filter.decodeText()];
    if (filter instanceof PDFArray) return filter.asArray().map((f) => (f instanceof PDFName ? f.decodeText() : "?"));
    return ["?"];
}

function hasPredictor(stream: PDFRawStream): boolean {
    const parms = stream.dict.lookup(PDFName.of("DecodeParms"));
    const dict = parms instanceof PDFArray ? parms.lookup(0) : parms;
    if (!(dict instanceof PDFDict)) return false;
    const predictor = dict.lookup(PDFName.of("Predictor"));
    return predictor instanceof PDFNumber && predictor.asNumber() > 1;
}

/** Contenu décodé d'un flux, sous plafond ; lève UnsafePdfError au-delà. */
export function decodeStreamSafely(stream: PDFStream, budget: DecodeBudget): Uint8Array {
    if (!(stream instanceof PDFRawStream)) {
        const contents = stream.getContents();
        budget.take(contents.length);
        return contents;
    }
    const raw = stream.getContents();
    const filters = filterNames(stream);
    if (filters.length === 0) {
        budget.take(raw.length);
        return raw;
    }
    if (filters.length === 1 && (filters[0] === "FlateDecode" || filters[0] === "Fl") && !hasPredictor(stream)) {
        try {
            const out = inflateSync(raw, { maxOutputLength: MAX_STREAM_BYTES });
            budget.take(out.length);
            return out;
        } catch (error) {
            if (error instanceof UnsafePdfError) throw error;
            if ((error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" || error instanceof RangeError) throw new UnsafePdfError();
            throw error;
        }
    }
    // Autres filtres : acceptés seulement s'ils sont petits (le décodeur de pdf-lib n'a pas de plafond)
    if (raw.length > MAX_UNCOMMON_RAW) throw new UnsafePdfError();
    const decoded = decodePDFRawStream(stream).decode();
    budget.take(decoded.length);
    return decoded;
}
