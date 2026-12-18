import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { COLORS, DIAPER, FEED, SIDE, TEXTURES, ago, fmtDate, nowHM, recordText, shiftDate } from "./labels";
import type { Dashboard, DiaperKind, FeedKind, Ready, RecordRow, Side } from "./types";
import "./style.css";

const app = new App({ name: "Baby Log", version: "0.1.0" }, {}, { autoResize: true });

function applyContext(ctx: McpUiHostContext) {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
  // Keep clear of notches and home indicators when the host reports them (mobile, fullscreen).
  const inset = ctx.safeAreaInsets;
  if (inset) {
    const root = document.documentElement.style;
    for (const side of ["top", "right", "bottom", "left"] as const) root.setProperty(`--safe-${side}`, `${inset[side]}px`);
  }
}

class ToolError extends Error {}

async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await app.callServerTool({ name, arguments: args });
  const text = res.content?.find((c) => c.type === "text")?.text ?? "";
  if (res.isError) throw new ToolError(text || "요청에 실패했습니다.");
  if (name !== "get_dashboard" && text) noteAction(text);
  return (res.structuredContent ?? {}) as Record<string, unknown>;
}

// ------------------------------------------------------------------ model context

/**
 * What the person did in this screen, so Claude knows about it on the next turn
 * ("기저귀 방금 갈았어" right after logging one here shouldn't make a duplicate).
 * The host keeps only the latest update, so each update carries the recent actions.
 */
const actions: string[] = [];
function noteAction(text: string) {
  actions.push(text.split("\n")[0]!);
  if (actions.length > 8) actions.shift();
}

function syncModelContext(d: Dashboard) {
  if (!app.getHostCapabilities()?.updateModelContext || actions.length === 0 || !d.family) return;
  const lines = ["사용자가 Baby Log 기록 화면에서 직접 한 일 (이미 저장됨, 다시 기록하지 말 것):", ...actions.map((a) => `- ${a}`)];
  if (d.baby) {
    lines.push(
      "",
      `현재 ${d.baby.name}: 마지막 수유 ${d.last.feeding ? `${d.last.feeding.local_date} ${d.last.feeding.local_time} ${recordText(d.last.feeding)}` : "없음"}, ` +
        `마지막 기저귀 ${d.last.diaper ? `${d.last.diaper.local_date} ${d.last.diaper.local_time} ${recordText(d.last.diaper)}` : "없음"}`,
    );
  }
  app.updateModelContext({ content: [{ type: "text", text: lines.join("\n") }] }).catch(() => {});
}

// ------------------------------------------------------------------ root

let pushData: (d: Dashboard) => void = () => {};
let pendingData: Dashboard | null = null;
app.ontoolresult = (result) => {
  const sc = result.structuredContent as Record<string, unknown> | undefined;
  if (sc && "now" in sc) {
    const d = result.structuredContent as unknown as Dashboard;
    pendingData = d;
    pushData(d);
  }
};
app.onhostcontextchanged = applyContext;

function Root() {
  const [data, setData] = useState<Dashboard | null>(pendingData);
  const [babyId, setBabyId] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pushData = (d) => {
      setData(d);
      if ("baby" in d && d.baby) setBabyId(d.baby.id);
    };
    if (pendingData) pushData(pendingData);
  }, []);

  async function reload(opts: { baby?: string; date?: string } = {}) {
    const baby = opts.baby ?? babyId;
    const date = opts.date ?? (data && data.family ? data.date : undefined);
    const d = (await call("get_dashboard", { ...(baby ? { baby } : {}), ...(date ? { date } : {}) })) as unknown as Dashboard;
    setData(d);
    if ("baby" in d && d.baby) setBabyId(d.baby.id);
    syncModelContext(d);
  }

  /** Run a mutation, then refresh. Errors show in a banner. */
  async function run(fn: () => Promise<unknown>, after: { baby?: string; date?: string } = {}) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await reload(after);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <main class="loading muted">불러오는 중…</main>;

  return (
    <main class={busy ? "busy" : ""}>
      {error && (
        <div class="banner" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      {data.family ? (
        <Home data={data} run={run} reload={reload} />
      ) : (
        <Setup name={data.me.name} run={run} />
      )}
    </main>
  );
}

type Run = (fn: () => Promise<unknown>, after?: { baby?: string; date?: string }) => Promise<boolean>;

// ------------------------------------------------------------------ setup

function Setup({ name, run }: { name: string | null; run: Run }) {
  const [babyName, setBabyName] = useState("");
  const [birth, setBirth] = useState("");
  const [code, setCode] = useState("");
  return (
    <div class="stack">
      <header class="intro">
        <h1>Baby Log</h1>
        <p class="muted">{name ? `${name}님, ` : ""}수유와 기저귀를 가족과 함께 기록해요.</p>
      </header>

      <section class="stack">
        <h2>새로 시작</h2>
        <input value={babyName} onInput={(e) => setBabyName(e.currentTarget.value)} placeholder="아기 이름" />
        <input type="date" value={birth} onInput={(e) => setBirth(e.currentTarget.value)} aria-label="생일 (선택)" />
        <button
          class="primary"
          disabled={!babyName.trim()}
          onClick={() =>
            run(() =>
              call("manage_family", { action: "create", baby_name: babyName.trim(), ...(birth ? { birth_date: birth } : {}) }),
            )
          }
        >
          시작하기
        </button>
      </section>

      <hr />

      <section class="stack">
        <h2>초대 코드로 참여</h2>
        <input
          class="code"
          value={code}
          maxLength={8}
          onInput={(e) => setCode(e.currentTarget.value.toUpperCase())}
          placeholder="8자리 코드"
        />
        <button disabled={code.trim().length < 8} onClick={() => run(() => call("manage_family", { action: "join", code }))}>
          참여하기
        </button>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ home

type Sheet = { mode: "feeding" | "diaper"; edit?: RecordRow } | null;

function summaryLine(s: Ready["summary"]): string {
  const ml = s.formula_ml + s.pumped_ml;
  const feed = [`수유 ${s.feedings}회`, ml ? `${ml}ml` : "", s.breast_min ? `직수 ${s.breast_min}분` : ""].filter(Boolean);
  const diaper = `기저귀 ${s.diapers}회${s.dirty ? ` (대변 ${s.dirty})` : ""}`;
  return `${feed.join(" · ")} · ${diaper}`;
}

function Home({ data, run, reload }: { data: Ready; run: Run; reload: (o?: { baby?: string; date?: string }) => Promise<void> }) {
  const [now, setNow] = useState(Date.now());
  const [sheet, setSheet] = useState<Sheet>(null);
  const [showFamily, setShowFamily] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const { baby, babies, last, summary, records, date, today } = data;
  const tz = data.family.timezone;
  const shared = data.family.members.length > 1;

  if (!baby) return <FamilyPanel data={data} run={run} />;

  return (
    <div class="stack">
      <header class="bar">
        <div class="tabs">
          {babies.map((b) => (
            <button
              class={`tab ${b.id === baby.id ? "on" : ""}`}
              onClick={() => b.id !== baby.id && run(async () => {}, { baby: b.id })}
            >
              {b.name}
            </button>
          ))}
        </div>
        <button class="link" onClick={() => setShowFamily(!showFamily)}>
          {showFamily ? "닫기" : "가족"}
        </button>
      </header>

      {showFamily && <FamilyPanel data={data} run={run} />}

      <dl class="last">
        <LastRow label="수유" rec={last.feeding} now={now} />
        <LastRow label="기저귀" rec={last.diaper} now={now} />
      </dl>

      {sheet ? (
        <RecordForm
          key={sheet.edit?.id ?? sheet.mode}
          sheet={sheet}
          last={sheet.mode === "feeding" ? last.feeding : last.diaper}
          tz={tz}
          date={date}
          today={today}
          onCancel={() => setSheet(null)}
          onSave={async (args) => {
            const ok = await run(() =>
              sheet.edit
                ? call("edit_record", { id: sheet.edit.id, ...args })
                : call(sheet.mode === "feeding" ? "log_feeding" : "log_diaper", { baby: baby.id, ...args }),
            );
            if (ok) setSheet(null);
          }}
          onDelete={
            sheet.edit
              ? async () => {
                  const ok = await run(() => call("edit_record", { id: sheet.edit!.id, delete: true }));
                  if (ok) setSheet(null);
                }
              : undefined
          }
        />
      ) : (
        <div class="pair">
          <button class="primary" onClick={() => setSheet({ mode: "feeding" })}>
            수유 기록
          </button>
          <button class="primary" onClick={() => setSheet({ mode: "diaper" })}>
            기저귀 기록
          </button>
        </div>
      )}

      <section>
        <nav class="day">
          <button class="icon" onClick={() => reload({ date: shiftDate(date, -1) })} aria-label="이전 날">
            ‹
          </button>
          <span>{fmtDate(date, today)}</span>
          <button class="icon" disabled={date >= today} onClick={() => reload({ date: shiftDate(date, 1) })} aria-label="다음 날">
            ›
          </button>
        </nav>
        <p class="sum muted">{summaryLine(summary)}</p>
        <ul class="list">
          {records.length === 0 && <li class="empty muted">기록이 없어요</li>}
          {records.map((r) => (
            <li>
              <button class="row" onClick={() => setSheet({ mode: r.type, edit: r })} aria-label={`${r.local_time} 기록 수정`}>
                <time>{r.local_time}</time>
                <span class="what">
                  <span class="kind">{r.type === "feeding" ? "수유" : "기저귀"}</span> {recordText(r)}
                  {r.memo && <span class="muted"> · {r.memo}</span>}
                </span>
                {shared && r.created_by_name && <span class="by muted">{r.created_by_name}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function LastRow({ label, rec, now }: { label: string; rec: RecordRow | null; now: number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {rec ? (
          <>
            <strong>{ago(rec.at, now)}</strong>
            <span class="muted">
              {rec.local_time} · {recordText(rec)}
            </span>
          </>
        ) : (
          <span class="muted">기록 없음</span>
        )}
      </dd>
    </div>
  );
}

// ------------------------------------------------------------------ form

function Seg<T extends string>({ value, options, onChange }: { value: T | null; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div class="seg">
      {(Object.keys(options) as T[]).map((k) => (
        <button class={value === k ? "on" : ""} onClick={() => onChange(k)} type="button">
          {options[k]}
        </button>
      ))}
    </div>
  );
}

function Stepper({ value, step, unit, onChange }: { value: number; step: number; unit: string; onChange: (v: number) => void }) {
  return (
    <div class="stepper">
      <button type="button" class="icon" onClick={() => onChange(Math.max(0, value - step))} aria-label="줄이기">
        −
      </button>
      <label>
        <input
          type="number"
          inputMode="numeric"
          value={value}
          onInput={(e) => onChange(Math.max(0, Number(e.currentTarget.value) || 0))}
        />
        <span class="muted">{unit}</span>
      </label>
      <button type="button" class="icon" onClick={() => onChange(value + step)} aria-label="늘리기">
        +
      </button>
    </div>
  );
}

const OTHER_SIDE: Record<Side, Side> = { left: "right", right: "left", both: "both" };

function RecordForm(props: {
  sheet: NonNullable<Sheet>;
  last: RecordRow | null;
  tz: string;
  date: string;
  today: string;
  onCancel: () => void;
  onSave: (args: Record<string, unknown>) => void;
  onDelete?: () => void;
}) {
  const { sheet, tz, date, today } = props;
  const e = sheet.edit;
  // A new feeding starts like the last one (same kind and amount, the other breast),
  // so the usual case is one tap on 저장.
  const prev = e ? null : props.last;
  const [time, setTime] = useState(e?.local_time ?? nowHM(tz));
  const [memo, setMemo] = useState(e?.memo ?? "");
  const [feedKind, setFeedKind] = useState<FeedKind>(e?.feed_kind ?? prev?.feed_kind ?? "formula");
  const [side, setSide] = useState<Side | null>(e ? e.side : prev?.side ? OTHER_SIDE[prev.side] : null);
  const [ml, setMl] = useState(e?.amount_ml ?? prev?.amount_ml ?? 120);
  const [minutes, setMinutes] = useState(e?.duration_min ?? prev?.duration_min ?? 15);
  const [diaperKind, setDiaperKind] = useState<DiaperKind>(e?.diaper_kind ?? "wet");
  const [color, setColor] = useState<string | null>(e?.stool_color ?? null);
  const [texture, setTexture] = useState<string | null>(e?.stool_texture ?? null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const recordDate = e?.local_date ?? (date === today ? null : date);

  function save() {
    const at = recordDate ? `${recordDate}T${time}` : time;
    const clear = e ? null : undefined; // when editing, null clears a field
    const base: Record<string, unknown> = { at, memo: memo.trim() || clear };
    if (sheet.mode === "feeding") {
      const breast = feedKind === "breast";
      props.onSave({
        ...base,
        kind: feedKind,
        side: breast ? side : clear,
        amount_ml: breast ? clear : ml,
        duration_min: breast ? minutes : clear,
      });
    } else {
      const stool = diaperKind !== "wet";
      props.onSave({
        ...base,
        kind: diaperKind,
        stool_color: stool ? color : clear,
        stool_texture: stool ? texture : clear,
      });
    }
  }

  return (
    <section class="sheet stack">
      <header class="bar">
        <h2>
          {sheet.mode === "feeding" ? "수유" : "기저귀"} {e ? "수정" : "기록"}
        </h2>
        <button class="link" onClick={props.onCancel}>
          취소
        </button>
      </header>

      {sheet.mode === "feeding" ? (
        <>
          <Seg value={feedKind} options={FEED} onChange={setFeedKind} />
          {feedKind === "breast" && <Seg value={side} options={SIDE} onChange={setSide} />}
          {feedKind === "breast" ? (
            <Stepper value={minutes} step={5} unit="분" onChange={setMinutes} />
          ) : (
            <Stepper value={ml} step={10} unit="ml" onChange={setMl} />
          )}
        </>
      ) : (
        <>
          <Seg value={diaperKind} options={DIAPER} onChange={setDiaperKind} />
          {diaperKind !== "wet" && (
            <>
              <div class="swatches" role="radiogroup" aria-label="대변 색">
                {Object.entries(COLORS).map(([k, [label, hex]]) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={color === k}
                    class={color === k ? "on" : ""}
                    title={label}
                    aria-label={label}
                    style={{ background: hex }}
                    onClick={() => setColor(color === k ? null : k)}
                  />
                ))}
              </div>
              <p class="swatch-label muted">{color ? COLORS[color as keyof typeof COLORS][0] : "변 색 (선택)"}</p>
              <Seg value={texture} options={TEXTURES} onChange={(v) => setTexture(texture === v ? null : v)} />
            </>
          )}
        </>
      )}

      <div class="fields">
        <label class="field">
          <span class="muted">{recordDate ? `${recordDate.slice(5).replace("-", "/")} 시각` : "시각"}</span>
          <input type="time" value={time} onInput={(ev) => setTime(ev.currentTarget.value)} />
        </label>
        <label class="field">
          <span class="muted">메모</span>
          <input value={memo} onInput={(ev) => setMemo(ev.currentTarget.value)} placeholder="선택" />
        </label>
      </div>

      <div class="pair">
        {props.onDelete ? (
          <button
            type="button"
            class={confirmDelete ? "danger" : ""}
            onClick={() => (confirmDelete ? props.onDelete!() : setConfirmDelete(true))}
          >
            {confirmDelete ? "정말 삭제" : "삭제"}
          </button>
        ) : (
          <button type="button" onClick={props.onCancel}>
            취소
          </button>
        )}
        <button type="button" class="primary" onClick={save}>
          저장
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ family

function FamilyPanel({ data, run }: { data: Ready; run: Run }) {
  const [invite, setInvite] = useState<{ code: string; expires_at: string } | null>(null);
  const [newBaby, setNewBaby] = useState("");
  const [newBirth, setNewBirth] = useState("");
  return (
    <section class="sheet stack">
      <h2>{data.family.name}</h2>
      <ul class="list plain">
        {data.family.members.map((m) => (
          <li>
            <span class="what">{m.name ?? m.email ?? "?"}</span>
            <span class="muted">{m.role === "owner" ? "관리자" : "구성원"}</span>
          </li>
        ))}
      </ul>
      {invite ? (
        <div class="invite">
          <strong>{invite.code}</strong>
          <span class="muted">{invite.expires_at}까지 · 1회용</span>
        </div>
      ) : (
        <button
          onClick={() =>
            run(async () => setInvite((await call("manage_family", { action: "invite" })) as { code: string; expires_at: string }))
          }
        >
          초대 코드 만들기
        </button>
      )}
      <hr />
      <h2>아기 추가</h2>
      <input value={newBaby} onInput={(e) => setNewBaby(e.currentTarget.value)} placeholder="이름" />
      <input type="date" value={newBirth} onInput={(e) => setNewBirth(e.currentTarget.value)} aria-label="생일 (선택)" />
      <button
        disabled={!newBaby.trim()}
        onClick={async () => {
          const ok = await run(() =>
            call("manage_family", { action: "add_baby", baby_name: newBaby.trim(), ...(newBirth ? { birth_date: newBirth } : {}) }),
          );
          if (ok) {
            setNewBaby("");
            setNewBirth("");
          }
        }}
      >
        추가
      </button>
    </section>
  );
}

// ------------------------------------------------------------------ boot

render(<Root />, document.getElementById("root")!);
app
  .connect()
  .then(async () => {
    const ctx = app.getHostContext();
    if (ctx) applyContext(ctx);
    // The host normally sends the show_baby_log result right after connecting; fetch only if it doesn't.
    for (let i = 0; i < 15 && !pendingData; i++) await new Promise((r) => setTimeout(r, 100));
    if (!pendingData) {
      const d = (await call("get_dashboard", {})) as unknown as Dashboard;
      pendingData = d;
      pushData(d);
    }
  })
  .catch((e) => console.error(e));
