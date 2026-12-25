import { Check, Copy, Plus, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { call } from "./app";
import { Field } from "./controls";
import type { Run } from "./home";
import { babyAge } from "./labels";
import { Collapse } from "./motion";
import markUrl from "./mark.png";
import type { Baby, Ready } from "./types";

/** Before there is a family: start one, or join by a code. */
export function Setup({ name, run }: { name: string | null; run: Run }) {
  const [babyName, setBabyName] = useState("");
  const [birth, setBirth] = useState("");
  const [code, setCode] = useState("");
  return (
    <>
      <header className="grid justify-items-center gap-2 pt-2 text-center">
        <img src={markUrl} alt="" width={61} height={64} className="h-16 w-auto" />
        <h1 className="text-2xl font-semibold tracking-tight">베이비로그</h1>
        <p className="text-muted-foreground text-sm">{name ? `${name}님, ` : ""}수유와 기저귀를 가족과 함께 기록해요.</p>
      </header>
      <Card className="gap-4 py-5">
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
      <Card className="py-5">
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
              <Button className="h-11 px-5" variant="outline" disabled={code.trim().length < 8} onClick={() => run(() => call("manage_family", { action: "join", code }))}>
                참여
              </Button>
            </div>
          </Field>
        </CardContent>
      </Card>
    </>
  );
}

/** A baby's name and age, with the birth date to set or correct. */
function BabyRow({ baby, today, run }: { baby: Baby; today: string; run: Run }) {
  const [birth, setBirth] = useState(baby.birth_date ?? "");
  useEffect(() => setBirth(baby.birth_date ?? ""), [baby.birth_date]);
  const changed = birth !== "" && birth !== baby.birth_date;
  return (
    <li className="grid gap-2 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[15px] font-medium">{baby.name}</span>
        <span className="text-muted-foreground text-xs tabular-nums">{baby.birth_date ? babyAge(baby.birth_date, today) : "생일 미등록"}</span>
      </div>
      <div className="flex gap-2">
        <Input className="h-11 flex-1" type="date" max={today} value={birth} onChange={(e) => setBirth(e.target.value)} aria-label={`${baby.name} 생일`} />
        {changed && (
          <Button className="h-11" onClick={() => run(() => call("manage_family", { action: "update_baby", baby: baby.id, birth_date: birth }))}>
            저장
          </Button>
        )}
      </div>
    </li>
  );
}

interface Invite {
  code: string;
  expires_at: string;
  url: string | null;
}

function InviteBox({ invite }: { invite: Invite }) {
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
        <code ref={ref} className="min-w-0 flex-1 font-mono text-sm break-all select-all">
          {text}
        </code>
        <Button variant="outline" className="h-11" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? "복사됨" : "복사"}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs leading-relaxed break-keep">
        {invite.url ? `이 링크를 가족에게 보내세요. Claude에서 참여할 때는 코드 ${invite.code}를 말하면 됩니다. ` : "가족이 베이비로그에서 이 코드로 참여하면 됩니다. "}
        한 사람만, {invite.expires_at}까지.
      </p>
    </div>
  );
}

/** Members and inviting, then the babies. */
export function FamilySection({ data, run }: { data: Ready; run: Run }) {
  const [invite, setInvite] = useState<Invite | null>(null);
  const [adding, setAdding] = useState(data.babies.length === 0);
  const [name, setName] = useState("");
  const [birth, setBirth] = useState("");
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {data.family.members.map((x, i) => (
          <Badge key={i} variant={x.role === "owner" ? "default" : "secondary"}>
            {x.name ?? x.email ?? "이름 없음"}
          </Badge>
        ))}
      </div>
      {invite ? (
        <InviteBox invite={invite} />
      ) : (
        <Button variant="outline" className="h-11" onClick={() => run(async () => setInvite((await call("manage_family", { action: "invite" })) as unknown as Invite))}>
          <UserPlus />
          가족 초대
        </Button>
      )}
      <ul className="divide-y border-t">
        {data.babies.map((b) => (
          <BabyRow key={b.id} baby={b} today={data.today} run={run} />
        ))}
      </ul>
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
