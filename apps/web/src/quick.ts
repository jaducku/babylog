import express, { Router } from "express";
import { formulaFor } from "@babylog/core/formula";
import { nextFeeding } from "@babylog/core/records";
import { addRecord, getFamilyContext, getRecord, UserError, type RecordInput } from "@babylog/core/repo";
import { signedIn } from "./family.js";
import { feedingText, QUICK_URL } from "./quick-buttons.js";
import { syncUrl } from "./snapshot.js";

/**
 * A feeding or a diaper, recorded now in one tap from the home: the only records the web app writes. Anything
 * with more to say (another time, another amount, a correction) stays with Claude. The session cookie is
 * SameSite=Lax, so no other site can send these forms.
 */
export const quick = Router();

quick.post(QUICK_URL, express.urlencoded({ extended: false, limit: "4kb" }), async (req, res) => {
  if (!signedIn(req, res)) return;
  const { baby: babyId, what, like } = (req.body ?? {}) as Record<string, unknown>;
  const script = req.accepts(["html", "json"]) === "json";
  try {
    const ctx = await getFamilyContext(req.user!);
    const baby = ctx?.babies.find((b) => b.id === babyId);
    if (!ctx || !baby) throw new UserError("BABY_NOT_FOUND", "아기를 찾을 수 없습니다.");
    let input: RecordInput;
    let said: string;
    if (what === "feeding") {
      // The feeding the button went by, not the last one by now: what it showed is what is recorded.
      const last = like ? await getRecord(ctx, String(like)) : null;
      if (last && (last.type !== "feeding" || last.baby_id !== baby.id)) throw new UserError("BAD_RECORD_ID", "수유 기록이 아닙니다.");
      const next = nextFeeding(last);
      // The formula used last, as when a feeding is recorded through Claude without naming one.
      input = { type: "feeding", ...next, formula_product_id: next.feed_kind === "formula" ? ((await formulaFor(ctx, undefined))?.id ?? null) : null };
      said = `${feedingText(next)} 기록했어요`;
    } else if (what === "wet" || what === "dirty") {
      input = { type: "diaper", diaper_kind: what };
      said = `${what === "wet" ? "소변" : "대변"} 기저귀 기록했어요`;
    } else throw new UserError("BAD_RECORD", "기록할 것을 알 수 없습니다.");
    await addRecord(ctx, req.user!, baby, input);
    if (script) return void res.json({ said });
    res.redirect(303, syncUrl(`/app?baby=${baby.id}`));
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    if (script) return void res.status(400).json({ error: err.code });
    res.redirect(303, syncUrl("/app"));
  }
});
