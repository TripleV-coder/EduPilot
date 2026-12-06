import { describe, expect, it } from "vitest";
import { BusyError, TimeoutError, withComputeLimit } from "@/lib/bulletins/model/limits";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("garde-fous de calcul", () => {
    it("au plus 2 traitements en même temps, les autres attendent", async () => {
        let active = 0;
        let peak = 0;
        const task = async () => {
            active++;
            peak = Math.max(peak, active);
            await sleep(20);
            active--;
            return true;
        };
        const results = await Promise.all(Array.from({ length: 6 }, () => withComputeLimit(task)));
        expect(results.every(Boolean)).toBe(true);
        expect(peak).toBe(2);
    });

    it("délai dépassé : refus clair, et la place est rendue", async () => {
        await expect(withComputeLimit(() => sleep(200), 20)).rejects.toBeInstanceOf(TimeoutError);
        await expect(withComputeLimit(async () => "ok")).resolves.toBe("ok");
    });

    it("file pleine : refus immédiat plutôt que saturation", async () => {
        const blockers = Array.from({ length: 8 }, () => withComputeLimit(() => sleep(60)));
        const extra = withComputeLimit(async () => "trop");
        const outcomes = await Promise.allSettled([...blockers, extra]);
        expect(outcomes.some((o) => o.status === "rejected" && o.reason instanceof BusyError)).toBe(true);
    });
});
