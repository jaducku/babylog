import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { Router, type Request, type Response } from "express";
import {
  ArrowRight,
  BarChart3,
  Droplets,
  MessageSquareText,
  Milk,
  Ruler,
  ShieldCheck,
  Smartphone,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { config } from "./config.js";
import { COLOR, DIAPER, FEED, SIDE, TEXTURE } from "@babylog/core/format";
import {
  exportRecords,
  getFamilyContext,
  listMembers,
  today,
  recordName,
  type FamilyContext,
} from "@babylog/core/repo";
import { listVaccinations } from "@babylog/core/vaccines";
import { brandUrl } from "@babylog/web-kit/assets";
import { CopyField, PageHeader, send } from "@babylog/web-kit/layout";
import { version } from "./build.js";
import { JoinByCode } from "./family.js";
import { Page } from "./page.js";
import { foods as formulaFoods } from "@babylog/core/formula";
import { supplementFoods } from "@babylog/core/supplements";
import { SNAPSHOT_SCHEMA, SNAPSHOT_URL, SnapshotReport, type Snapshot } from "./snapshot.js";

const gzipAsync = promisify(gzip);

/** The user portal: service intro, connector guide, and a view-only report of the user's own family. */
export const portal = Router();

const connectorUrl = () => config.mcpUrl;

// ---------------------------------------------------------------- public pages

portal.get("/", (req, res) => {
  const s = req.session;
  send(
    res,
    <Page title="아기 수유·기저귀 기록" session={s}>
      <div className="grid grid-cols-1 gap-8">
        <section className="mx-auto flex w-full max-w-2xl flex-col items-center gap-6 text-center md:py-8">
          <img src={brandUrl("logo.png")} alt="베이비로그 Babylog" width={141} height={160} className="h-40 w-auto sm:h-48" />
          <Badge variant="outline">
            <MessageSquareText />
            Claude 커넥터
          </Badge>
          <div className="grid grid-cols-1 gap-2">
            <h1 className="text-base font-semibold">
              아기 수유·기저귀 기록,
              <br />
              Claude에게 말로 남기세요
            </h1>
            <p className="text-muted-foreground max-w-xl text-[15px] leading-relaxed text-balance break-keep">
              “방금 분유 120ml 먹였어”라고 말하면 기록되고, 가족이 같은 기록을 봅니다. 기록 화면은 대화 안에서 바로 열립니다.
            </p>
          </div>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            {s ? (
              <Button asChild size="xl">
                <a href="/app">
                  내 기록 보기 <ArrowRight />
                </a>
              </Button>
            ) : (
              <>
                <Button asChild size="xl">
                  <a href="/signup">
                    회원가입 <ArrowRight />
                  </a>
                </Button>
                <Button asChild size="xl" variant="outline">
                  <a href="/login">로그인</a>
                </Button>
              </>
            )}
          </div>
        </section>

        <section className="grid grid-cols-1 gap-4">
          <h2 className="font-semibold">이렇게 씁니다</h2>
          <div className="grid grid-cols-1 gap-4 min-[75rem]:grid-cols-3">
            <InfoCard mark={1} title="회원가입" text="이메일로 계정을 만듭니다." />
            <InfoCard mark={2} title="Claude에 커넥터 추가" text="설정 → 커넥터 → 사용자 지정 커넥터 추가에 아래 주소를 넣습니다.">
              <a className="inline-flex min-h-11 items-center text-[15px] underline underline-offset-4" href="/connect">
                자세한 연결 방법
              </a>
            </InfoCard>
            <InfoCard mark={3} title="대화로 기록" text="“2시에 왼쪽 15분 수유”, “기저귀 갈았어, 노란 대변”, “오늘 기록 보여줘”" />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>커넥터 주소</CardTitle>
            </CardHeader>
            <CardContent>
              <CopyField value={connectorUrl()} />
            </CardContent>
          </Card>
        </section>

        <section className="grid grid-cols-1 gap-4">
          <h2 className="font-semibold">할 수 있는 것</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 min-[75rem]:grid-cols-3">
            <InfoCard mark={<Milk />} title="수유" text="분유·유축 양(ml), 직수 좌우와 시간. 다음 수유는 직전 기록을 기본값으로." />
            <InfoCard mark={<Droplets />} title="기저귀" text="소변·대변, 변 색과 상태를 함께." />
            <InfoCard mark={<Ruler />} title="측정" text="몸무게·체온·키·머리둘레를 기록하고 지난번과 달라진 만큼을 함께." />
            <InfoCard mark={<Users />} title="가족 공유" text="초대 링크 하나로 배우자·조부모와 같은 기록을." />
            <InfoCard mark={<Smartphone />} title="대화 속 기록 화면" text="Claude 안에서 바로 열리는 휴대폰용 화면으로 입력·수정." />
            <InfoCard mark={<BarChart3 />} title="웹 리포트" text="언제 먹고 언제 갈았는지 한눈에 보는 달력, 몸무게·체온·키 변화, CSV 내려받기 (보기 전용)." />
            <InfoCard mark={<ShieldCheck />} title="기록은 가족만" text="운영자용 DB 권한에는 기록·아기·가족 정보를 읽을 권한이 없습니다." />
          </div>
        </section>
      </div>
    </Page>,
  );
});

/** A step (its number) or a feature (its icon) on the landing page. */
function InfoCard({ mark, title, text, children }: { mark: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <Card>
      <CardHeader className="gap-2">
        <span className="bg-muted flex size-9 items-center justify-center rounded-lg text-[15px] font-semibold [&_svg]:size-4">{mark}</span>
        <CardTitle className="pt-1">{title}</CardTitle>
        <CardDescription className="leading-relaxed break-keep">{text}</CardDescription>
        {children}
      </CardHeader>
    </Card>
  );
}

portal.get("/connect", (req, res) => {
  send(
    res,
    <Page title="Claude 연결 방법" session={req.session}>
      <div className="mx-auto grid max-w-2xl gap-6">
        <PageHeader title="Claude에 연결하기" description="한 번 연결하면 웹·데스크톱·모바일 Claude에서 모두 쓸 수 있습니다." />
        <Card>
          <CardHeader>
            <CardTitle>커넥터 주소</CardTitle>
          </CardHeader>
          <CardContent>
            <CopyField value={connectorUrl()} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>순서</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="grid grid-cols-1 gap-4">
              {[
                <>claude.ai 또는 Claude 데스크톱 앱에서 <b>설정 → 커넥터</b>를 엽니다.</>,
                <><b>사용자 지정 커넥터 추가</b>를 누르고 이름(예: 베이비로그)과 위 주소를 넣습니다.</>,
                <><b>연결</b>을 누르면 베이비로그 로그인 창이 열립니다. 로그인하고 권한을 허용합니다.</>,
                <>새 대화에서 “아기 기록 보여줘”라고 말해 보세요. 처음이면 아기 이름을 묻고 가족을 만듭니다.</>,
              ].map((step, i) => (
                <li key={i} className="flex gap-3 text-[15px] leading-relaxed break-keep">
                  <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold">{i + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>가족과 함께 쓰기</CardTitle>
          </CardHeader>
          <CardContent className="text-[15px] leading-relaxed break-keep">
            내 기록 → 가족 초대에서 링크를 만들어 보내세요. 받은 사람은 가입하고 “참여하기”를 누르면 웹에서 같은 기록을 봅니다. 기록도 남기려면 그
            사람의 Claude에도 커넥터를 연결합니다. Claude에게 “초대 코드 만들어줘”라고 해도 됩니다.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Claude Code나 다른 프로그램에서 쓰기</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 justify-items-start gap-4 text-[15px] leading-relaxed break-keep">
            <p>로그인 창을 쓰기 어려운 프로그램은 액세스 토큰으로 연결합니다. 토큰을 만들면 Claude Code에 붙여 넣을 명령도 함께 보여 드립니다.</p>
            <Button asChild variant="outline">
              <a href="/app/tokens">액세스 토큰 만들기</a>
            </Button>
          </CardContent>
        </Card>
        <p className="text-muted-foreground text-[13px] break-keep">조직(Team·Enterprise) 계정은 조직 관리자가 커넥터를 먼저 추가해야 할 수 있습니다.</p>
      </div>
    </Page>,
  );
});

function Prose({ title, children, session }: { title: string; children: ReactNode; session: Request["session"] }) {
  return (
    <Page title={title} session={session}>
      <div className="mx-auto grid max-w-2xl gap-6">
        <PageHeader title={title} />
        <Card>
          <CardContent className="[&_h2]:text-foreground text-muted-foreground grid gap-3 text-[15px] leading-relaxed break-keep [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h2:first-child]:mt-0 [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-2 [&_ul]:pl-6">
            {children}
          </CardContent>
        </Card>
      </div>
    </Page>
  );
}

portal.get("/privacy", (req, res) => {
  send(
    res,
    <Prose title="개인정보 처리방침" session={req.session}>
      <h2>모으는 정보</h2>
      <ul>
        <li>계정: 이메일, 이름(선택), 비밀번호(인증 서버에 해시로 저장)</li>
        <li>기록: 아기 기본정보(이름, 생일, 성별, 출생 몸무게·키), 수유·기저귀·영양제·약·예방접종 기록과 메모, 측정값(몸무게, 체온, 키, 머리둘레), 가족 구성원</li>
        <li>액세스 토큰(만든 경우): 이름, 만료일, 마지막 사용 시각. 토큰은 해시로만 저장하고, 폐기하면 바로 삭제합니다.</li>
        <li>내 기기에 저장: 웹 리포트를 열면 마지막으로 불러온 기록이 그 기기의 브라우저(앱)에 저장되고, 로그아웃하면 지워집니다.</li>
        <li>이용 기록: 도구 호출 시각, 도구 이름, 성공·실패 여부와 오류 코드, 처리 시간, 클라이언트 종류. 요청 내용과 결과는 남기지 않습니다.</li>
      </ul>
      <h2>쓰는 곳</h2>
      <p>기록 저장·조회와 가족 공유, 서비스 장애 대응과 사용량 파악에만 씁니다. 광고나 제3자 제공에 쓰지 않습니다.</p>
      <h2>보관 기간</h2>
      <ul>
        <li>계정과 기록: 탈퇴하거나 가족을 떠날 때까지. 마지막 구성원이 가족을 떠나면 그 가족의 기록은 바로 삭제됩니다.</li>
        <li>이용 기록: 90일 뒤 자동 삭제</li>
      </ul>
      <h2>운영자의 접근</h2>
      <p>운영 콘솔은 통계 전용 데이터베이스 권한으로만 조회하며, 이 권한으로는 기록·아기·가족·계정 정보를 읽을 수 없습니다.</p>
      <h2>처리 위탁</h2>
      <p>서비스는 Railway(미국) 인프라에서 운영됩니다.</p>
      {config.contactEmail && (
        <>
          <h2>문의</h2>
          <p>{config.contactEmail}</p>
        </>
      )}
    </Prose>,
  );
});

portal.get("/terms", (req, res) => {
  send(
    res,
    <Prose title="이용약관" session={req.session}>
      <ul>
        <li>베이비로그는 육아 기록을 돕는 도구이며 의료 조언을 제공하지 않습니다. 아기 건강이 걱정되면 의료진과 상담하세요.</li>
        <li>기록은 사용자가 입력한 그대로 저장되며, 정확성은 사용자에게 책임이 있습니다.</li>
        <li>서비스는 예고 없이 바뀌거나 중단될 수 있습니다. 중요한 기록은 CSV로 내려받아 보관하세요.</li>
        <li>다른 사람의 계정을 쓰거나 서비스를 방해하는 행위는 금지되며, 이 경우 이용을 제한할 수 있습니다.</li>
      </ul>
    </Prose>,
  );
});

// ---------------------------------------------------------------- report (login required)

function requireLogin(req: Request, res: Response): boolean {
  if (req.session && req.user) return true;
  res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  return false;
}

portal.get("/app", async (req, res) => {
  if (!requireLogin(req, res)) return;
  const s = req.session!;
  const ctx = await getFamilyContext(req.user!);
  if (!ctx || ctx.babies.length === 0) {
    return send(
      res,
      <Page title="내 기록" session={s} area="app">
        <div className="mx-auto grid max-w-md gap-6 py-8 text-center">
          <div className="bg-muted mx-auto flex size-12 items-center justify-center rounded-full">
            <Milk className="size-5" />
          </div>
          <div className="grid grid-cols-1 gap-2">
            <h1 className="text-base font-semibold">아직 기록이 없어요</h1>
            <p className="text-muted-foreground text-[15px] leading-relaxed break-keep">
              기록은 Claude에서 시작합니다. 커넥터를 연결한 뒤 “베이비로그 시작해줘”라고 말하세요. 가족이 이미 쓰고 있다면 초대 링크를 열거나 코드를 넣어 참여하세요.
            </p>
          </div>
          <JoinByCode />
          <Button asChild size="xl" className="mx-auto">
            <a href="/connect">Claude 연결 방법</a>
          </Button>
          <p className="text-muted-foreground text-[13px]">로그인 계정: {s.email ?? s.name ?? ""}</p>
        </div>
      </Page>,
    );
  }
  send(
    res,
    <Page title="내 기록" session={s} area="app" tabs>
      <SnapshotReport snapshot={await snapshot(ctx, s.email)} query={req.query} version={version} />
    </Page>,
  );
});

/** Everything the report shows, all babies and all time. */
async function snapshot(ctx: FamilyContext, email: string | null): Promise<Snapshot> {
  const [members, records, foods, supplements, shots] = await Promise.all([
    listMembers(ctx),
    exportRecords(ctx),
    formulaFoods(ctx),
    supplementFoods(ctx),
    Promise.all(ctx.babies.map((b) => listVaccinations(ctx, b.id))),
  ]);
  return {
    schema: SNAPSHOT_SCHEMA,
    at: new Date().toISOString(),
    email: email ?? "",
    family: { name: ctx.familyName, timezone: ctx.timezone },
    members: [...members],
    babies: ctx.babies.map((b, i) => ({ ...b, records: records.filter((r) => r.baby_id === b.id), vaccinations: [...shots[i]!] })),
    foods,
    supplements,
  };
}

/** The snapshot for the service worker, which keeps it on the device (sw/sw.tsx). */
portal.get(SNAPSHOT_URL, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!req.session || !req.user) return void res.status(401).json({ error: "login" });
  const ctx = await getFamilyContext(req.user);
  if (!ctx || ctx.babies.length === 0) return void res.status(404).json({ error: "empty" });
  const body = JSON.stringify(await snapshot(ctx, req.session.email));
  res.type("json").vary("Accept-Encoding");
  if (!req.acceptsEncodings("gzip")) return void res.send(body);
  // The whole history: about a tenth of the size compressed.
  res.set("Content-Encoding", "gzip").send(await gzipAsync(body));
});

portal.get("/app/export.csv", async (req, res) => {
  if (!requireLogin(req, res)) return;
  const ctx = await getFamilyContext(req.user!);
  if (!ctx) return void res.redirect("/app");
  const baby = ctx.babies.find((b) => b.id === req.query.baby) ?? ctx.babies[0];
  const rows = baby ? await exportRecords(ctx, baby.id) : [];
  const header = ["날짜", "시간", "아기", "종류", "수유 방법", "분유 제품", "방향", "양(ml)", "시간(분)", "분유 비용(원)", "기저귀", "변 색", "변 상태", "몸무게(kg)", "체온(℃)", "키(cm)", "머리둘레(cm)", "영양제·약", "먹인 양", "메모", "기록한 사람"];
  const lines = rows.map((r) =>
    [
      r.local_date,
      r.local_time,
      r.baby_name,
      recordName(r),
      r.feed_kind ? FEED[r.feed_kind] : "",
      r.formula_name ?? "",
      r.side ? SIDE[r.side] : "",
      r.amount_ml ?? "",
      r.duration_min ?? "",
      r.formula_cost_won ?? "",
      r.diaper_kind ? DIAPER[r.diaper_kind] : "",
      r.stool_color ? (COLOR[r.stool_color] ?? r.stool_color) : "",
      r.stool_texture ? (TEXTURE[r.stool_texture] ?? r.stool_texture) : "",
      r.weight_g != null ? r.weight_g / 1000 : "",
      r.temp_c ?? "",
      r.height_mm != null ? r.height_mm / 10 : "",
      r.head_mm != null ? r.head_mm / 10 : "",
      r.supplement_name ?? "",
      r.dose != null ? `${r.dose}${r.supplement_unit ?? ""}` : "",
      r.memo ?? "",
      r.created_by_name ?? "",
    ].map(csvCell),
  );
  const stamp = (await today(ctx.timezone)).replaceAll("-", "");
  res
    .type("text/csv; charset=utf-8")
    .set("Content-Disposition", `attachment; filename="baby-log-${stamp}.csv"`)
    .set("Cache-Control", "no-store")
    .send("\uFEFF" + [header.map(csvCell), ...lines].map((l) => l.join(",")).join("\r\n") + "\r\n");
});

/** Quote for CSV and defuse spreadsheet formulas in free text. */
function csvCell(v: string | number | undefined): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
