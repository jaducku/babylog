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
}

class ToolError extends Error {}

async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await app.callServerTool({ name, arguments: args });
  const text = res.content?.find((c) => c.type === "text")?.text ?? "";
  if (res.isError) throw new ToolError(text || "요청에 실패했습니다.");
  return (res.structuredContent ?? {}) as Record<string, unknown>;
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

  if (!data) return <div class="loading">불러오는 중…</div>;

  return (
    <main class={busy ? "busy" : ""}>
      {error && (
        <div class="banner" onClick={() => setError(null)}>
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
    <div class="setup">
      <h1>Baby Log</h1>
      <p class="muted">{name ? `${name}님, ` : ""}수유와 기저귀를 가족과 함께 기록해요.</p>
      <section class="card">
        <h2>새로 시작하기</h2>
        <label>
          <span>아기 이름</span>
          <input value={babyName} onInput={(e) => setBabyName(e.currentTarget.value)} placeholder="예: 하율" />
        </label>
        <label>
          <span>
            생일 <span class="muted">(선택)</span>
          </span>
          <input type="date" value={birth} onInput={(e) => setBirth(e.currentTarget.value)} />
        </label>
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
      <section class="card">
        <h2>초대 코드로 참여</h2>
        <p class="muted small">가족이 보낸 8자리 코드를 입력하세요.</p>
        <div class="row">
          <input
            class="code"
            value={code}
            maxLength={8}
            onInput={(e) => setCode(e.currentTarget.value.toUpperCase())}
            placeholder="ABCD2345"
          />
          <button disabled={code.trim().length < 8} onClick={() => run(() => call("manage_family", { action: "join", code }))}>
            참여
          </button>
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ home

type Sheet = { mode: "feeding" | "diaper"; edit?: RecordRow } | null;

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

  if (!baby) {
    return <FamilyPanel data={data} run={run} />;
  }

  return (
    <>
      <header class="top">
        <div class="babies">
          {babies.map((b) => (
            <button
              class={`chip ${b.id === baby.id ? "on" : ""}`}
              onClick={() => b.id !== baby.id && run(async () => {}, { baby: b.id })}
            >
              {b.name}
            </button>
          ))}
        </div>
        <button class="ghost small" onClick={() => setShowFamily(!showFamily)}>
          {data.family.name} ⚙
        </button>
      </header>

      {showFamily && <FamilyPanel data={data} run={run} />}

      <section class="status">
        <StatusTile icon="🍼" label="마지막 수유" rec={last.feeding} now={now} tone="feed" />
        <StatusTile icon="🧷" label="마지막 기저귀" rec={last.diaper} now={now} tone="diaper" />
      </section>

      {sheet ? (
        <RecordForm
          key={sheet.edit?.id ?? sheet.mode}
          sheet={sheet}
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
        <section class="actions">
          <button class="big feed" onClick={() => setSheet({ mode: "feeding" })}>
            + 수유
          </button>
          <button class="big diaper" onClick={() => setSheet({ mode: "diaper" })}>
            + 기저귀
          </button>
        </section>
      )}

      <nav class="day">
        <button class="ghost" onClick={() => reload({ date: shiftDate(date, -1) })} aria-label="이전 날">
          ‹
        </button>
        <span>{fmtDate(date, today)}</span>
        <button class="ghost" disabled={date >= today} onClick={() => reload({ date: shiftDate(date, 1) })} aria-label="다음 날">
          ›
        </button>
      </nav>

      <section class="summary">
        <div>
          <b>{summary.feedings}</b>
          <span>수유</span>
        </div>
        <div>
          <b>{summary.formula_ml + summary.pumped_ml}</b>
          <span>ml</span>
        </div>
        <div>
          <b>{summary.breast_min}</b>
          <span>직수 분</span>
        </div>
        <div>
          <b>{summary.wet}</b>
          <span>소변</span>
        </div>
        <div>
          <b>{summary.dirty}</b>
          <span>대변</span>
        </div>
      </section>

      <ul class="timeline">
        {records.length === 0 && <li class="empty">이 날은 기록이 없어요</li>}
        {records.map((r) => (
          <li class={r.type} onClick={() => setSheet({ mode: r.type, edit: r })}>
            <time>{r.local_time}</time>
            <span class="dot" />
            <span class="what">
              {recordText(r)}
              {r.memo && <em> · {r.memo}</em>}
            </span>
            {r.created_by_name && <span class="by">{r.created_by_name}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

function StatusTile({ icon, label, rec, now, tone }: { icon: string; label: string; rec: RecordRow | null; now: number; tone: string }) {
  return (
    <div class={`tile ${tone}`}>
      <div class="tile-label">
        {icon} {label}
      </div>
      {rec ? (
        <>
          <div class="tile-main">{ago(rec.at, now)}</div>
          <div class="tile-sub">
            {rec.local_time} · {recordText(rec)}
          </div>
        </>
      ) : (
        <div class="tile-main muted">기록 없음</div>
      )}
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
      <button type="button" onClick={() => onChange(Math.max(0, value - step))}>
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        value={value}
        onInput={(e) => onChange(Math.max(0, Number(e.currentTarget.value) || 0))}
      />
      <span class="unit">{unit}</span>
      <button type="button" onClick={() => onChange(value + step)}>
        +
      </button>
    </div>
  );
}

function RecordForm(props: {
  sheet: NonNullable<Sheet>;
  tz: string;
  date: string;
  today: string;
  onCancel: () => void;
  onSave: (args: Record<string, unknown>) => void;
  onDelete?: () => void;
}) {
  const { sheet, tz, date, today } = props;
  const e = sheet.edit;
  const [time, setTime] = useState(e?.local_time ?? nowHM(tz));
  const [memo, setMemo] = useState(e?.memo ?? "");
  const [feedKind, setFeedKind] = useState<FeedKind>(e?.feed_kind ?? "formula");
  const [side, setSide] = useState<Side | null>(e?.side ?? null);
  const [ml, setMl] = useState(e?.amount_ml ?? 120);
  const [minutes, setMinutes] = useState(e?.duration_min ?? 15);
  const [diaperKind, setDiaperKind] = useState<DiaperKind>(e?.diaper_kind ?? "wet");
  const [color, setColor] = useState<string | null>(e?.stool_color ?? null);
  const [texture, setTexture] = useState<string | null>(e?.stool_texture ?? null);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const recordDate = e?.local_date ?? (date === today ? null : date);

  function save() {
    const at = recordDate ? `${recordDate}T${time}` : time;
    const base: Record<string, unknown> = { at, memo: memo.trim() || (e ? null : undefined) };
    if (sheet.mode === "feeding") {
      const breast = feedKind === "breast";
      props.onSave({
        ...base,
        kind: feedKind,
        side: breast ? side : e ? null : undefined,
        amount_ml: breast ? (e ? null : undefined) : ml,
        duration_min: breast ? minutes : e ? null : undefined,
      });
    } else {
      const stool = diaperKind !== "wet";
      props.onSave({
        ...base,
        kind: diaperKind,
        stool_color: stool ? color : e ? null : undefined,
        stool_texture: stool ? texture : e ? null : undefined,
      });
    }
  }

  return (
    <section class={`card form ${sheet.mode === "feeding" ? "feed" : "diaper"}`}>
      <h2>
        {sheet.mode === "feeding" ? "🍼 수유" : "🧷 기저귀"} {e ? "수정" : "기록"}
      </h2>
      {sheet.mode === "feeding" ? (
        <>
          <Seg value={feedKind} options={FEED} onChange={setFeedKind} />
          {feedKind === "breast" ? (
            <>
              <Seg value={side} options={SIDE} onChange={setSide} />
              <Stepper value={minutes} step={5} unit="분" onChange={setMinutes} />
            </>
          ) : (
            <>
              <Stepper value={ml} step={10} unit="ml" onChange={setMl} />
              <div class="presets">
                {[60, 90, 120, 150, 180].map((v) => (
                  <button type="button" class={ml === v ? "on" : ""} onClick={() => setMl(v)}>
                    {v}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <Seg value={diaperKind} options={DIAPER} onChange={setDiaperKind} />
          {diaperKind !== "wet" && (
            <>
              <div class="swatches">
                {Object.entries(COLORS).map(([k, [label, hex]]) => (
                  <button
                    type="button"
                    class={color === k ? "on" : ""}
                    title={label}
                    aria-label={label}
                    style={{ background: hex }}
                    onClick={() => setColor(color === k ? null : k)}
                  />
                ))}
              </div>
              <Seg value={texture} options={TEXTURES} onChange={(v) => setTexture(texture === v ? null : v)} />
            </>
          )}
        </>
      )}
      <div class="row">
        <label class="time">
          {recordDate ? `${recordDate.slice(5).replace("-", "/")} ` : ""}시각
          <input type="time" value={time} onInput={(ev) => setTime(ev.currentTarget.value)} />
        </label>
        <input class="memo" value={memo} onInput={(ev) => setMemo(ev.currentTarget.value)} placeholder="메모 (선택)" />
      </div>
      <div class="row buttons">
        {props.onDelete && (
          <button
            type="button"
            class={`danger ${confirmDelete ? "armed" : ""}`}
            onClick={() => (confirmDelete ? props.onDelete!() : setConfirmDelete(true))}
          >
            {confirmDelete ? "정말 삭제" : "삭제"}
          </button>
        )}
        <span class="grow" />
        <button type="button" class="ghost" onClick={props.onCancel}>
          취소
        </button>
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
    <section class="card family">
      <h2>{data.family.name}</h2>
      <p class="small muted">
        구성원: {data.family.members.map((m) => `${m.name ?? m.email ?? "?"}${m.role === "owner" ? " (관리자)" : ""}`).join(", ")}
      </p>
      <div class="row">
        <button
          onClick={() =>
            run(async () => setInvite((await call("manage_family", { action: "invite" })) as { code: string; expires_at: string }))
          }
        >
          가족 초대 코드 만들기
        </button>
        {invite && (
          <span class="invite">
            <b>{invite.code}</b> <span class="small muted">{invite.expires_at}까지 · 1회용</span>
          </span>
        )}
      </div>
      <div class="row">
        <input value={newBaby} onInput={(e) => setNewBaby(e.currentTarget.value)} placeholder="아기 추가 (이름)" />
        <input type="date" value={newBirth} onInput={(e) => setNewBirth(e.currentTarget.value)} />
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
      </div>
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
    // If the host didn't hand us a tool result (or we were opened another way), fetch ourselves.
    if (!pendingData) {
      const d = (await call("get_dashboard", {})) as unknown as Dashboard;
      pendingData = d;
      pushData(d);
    }
  })
  .catch((e) => console.error(e));
