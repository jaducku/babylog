import { Check, Copy, Plus, UserPlus } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { call } from "./app";
import { Field } from "./controls";
import { babyAge, shortStamp } from "./labels";
import { Collapse } from "./motion";
import markUrl from "./mark.png";
import type { Ready, Run } from "./types";

/** Before there is a family: start one, or join by a code. */
export function Setup({ name, run }: { name: string | null; run: Run }) {
  const [babyName, setBabyName] = useState("");
  const [birth, setBirth] = useState("");
  const [code, setCode] = useState("");
  return (
    <>
      <header className="grid justify-items-center gap-2 pt-2 text-center">
        <img src={markUrl} alt="" width={61} height={64} className="h-16 w-auto" />
        <h1 className="text-base font-semibold">베이비로그</h1>
        <p className="text-muted-foreground text-[13px]">{name ? `${name}님, ` : ""}수유와 기저귀를 가족과 함께 기록해요.</p>
      </header>
      <Card className="gap-4">
        <CardHeader className="px-4">
          <CardTitle>새로 시작</CardTitle>
          <CardDescription>아기를 등록하면 가족이 만들어져요.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 px-4">
          <Field label="아기 이름">
            <Input className="h-11" value={babyName} onChange={(e) => setBabyName(e.target.value)} placeholder="아기 이름" />
          </Field>
          <Field label="생일 (선택)">
            <Input className="h-11" type="date" value={birth} onChange={(e) => setBirth(e.target.value)} />
          </Field>
          <Button
            size="xl"
            disabled={!babyName.trim()}
            onClick={() => run(() => call("manage_family", { action: "create", baby_name: babyName.trim(), ...(birth ? { birth_date: birth } : {}) }))}
          >
            시작하기
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="px-4">
          <Field label="가족에게 받은 초대 코드">
            <div className="flex gap-2">
              <Input
                className="h-11 uppercase placeholder:normal-case"
                value={code}
                maxLength={12}
                autoComplete="off"
                autoCapitalize="characters"
                onChange={(e) => setCode(e.target.value)}
                placeholder="8자리 코드"
                aria-label="초대 코드"
              />
              <Button className="h-11 px-4" variant="outline" disabled={code.trim().length < 8} onClick={() => run(() => call("manage_family", { action: "join", code }))}>
                참여
              </Button>
            </div>
          </Field>
        </CardContent>
      </Card>
    </>
  );
}

interface Invite {
  code: string;
  expires_at: string;
  url: string | null;
}

function InviteBox({ invite, today }: { invite: Invite; today: string }) {
  const text = invite.url ?? invite.code;
  const ref = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The host may not let the view copy: select it, so the person can.
      if (ref.current) getSelection()?.selectAllChildren(ref.current);
    }
  }
  return (
    <div className="invite bg-muted/50 grid gap-2 rounded-lg border p-3">
      <div className="flex items-center gap-2">
        <code ref={ref} className="min-w-0 flex-1 font-mono text-[15px] break-all select-all">
          {text}
        </code>
        <Button variant="outline" className="h-11" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? "복사됨" : "복사"}
        </Button>
      </div>
      <p className="text-muted-foreground text-[13px] leading-relaxed break-keep">
        {invite.url ? `이 링크를 가족에게 보내세요. Claude에서 참여할 때는 코드 ${invite.code}를 말하면 됩니다. ` : "가족이 베이비로그에서 이 코드로 참여하면 됩니다. "}
        한 사람만, {shortStamp(invite.expires_at, today)}까지.
      </p>
    </div>
  );
}

/** Members, each with their part as on the web's family page, inviting, then the babies (their facts are on the baby page). */
export function FamilySection({ data, run }: { data: Ready; run: Run }) {
  const [invite, setInvite] = useState<Invite | null>(null);
  const [adding, setAdding] = useState(data.babies.length === 0);
  const [name, setName] = useState("");
  const [birth, setBirth] = useState("");
  return (
    <>
      <section className="members grid gap-1">
        <h2 className="text-muted-foreground text-[13px] font-medium">구성원 {data.family.members.length}명</h2>
        <ul className="divide-y">
          {data.family.members.map((x, i) => (
            <li key={i} className="flex min-h-11 items-center justify-between gap-2 py-2">
              <span className="min-w-0 truncate text-[15px] font-medium">{x.name ?? x.email ?? "이름 없음"}</span>
              <Badge variant={x.role === "owner" ? "outline" : "secondary"}>{x.role === "owner" ? "관리자" : "구성원"}</Badge>
            </li>
          ))}
        </ul>
      </section>
      {invite ? (
        <InviteBox invite={invite} today={data.today} />
      ) : (
        <Button variant="outline" className="h-11" onClick={() => run(async () => setInvite((await call("manage_family", { action: "invite" })) as unknown as Invite))}>
          <UserPlus />
          가족 초대
        </Button>
      )}
      <section className="babies grid gap-1">
        <h2 className="text-muted-foreground text-[13px] font-medium">아기</h2>
        <ul className="divide-y">
        {data.babies.map((b) => (
          <li key={b.id} className="flex min-h-11 items-center justify-between gap-2 py-2">
            <span className="text-[15px] font-medium">{b.name}</span>
            <span className="text-muted-foreground text-[13px] tabular-nums">{b.birth_date ? babyAge(b.birth_date, data.today) : "생일 미등록"}</span>
          </li>
        ))}
        </ul>
      </section>
      {!adding && (
        <Button variant="ghost" className="text-muted-foreground -mt-3 h-11 justify-self-start px-2" onClick={() => setAdding(true)}>
          <Plus />
          아기 추가
        </Button>
      )}
      <Collapse show={adding}>
        <div className="grid gap-3 p-1">
          <div className="grid grid-cols-2 gap-3">
            <Field label="아기 이름">
              <Input className="h-11" value={name} onChange={(e) => setName(e.target.value)} aria-label="아기 이름" />
            </Field>
            <Field label="생일 (선택)">
              <Input className="h-11" type="date" value={birth} onChange={(e) => setBirth(e.target.value)} aria-label="생일 (선택)" />
            </Field>
          </div>
          <Button
            className="h-11"
            disabled={!name.trim()}
            onClick={async () => {
              if (!(await run(() => call("manage_family", { action: "add_baby", baby_name: name.trim(), ...(birth ? { birth_date: birth } : {}) })))) return;
              setAdding(false);
              setName("");
              setBirth("");
            }}
          >
            추가
          </Button>
        </div>
      </Collapse>
    </>
  );
}
