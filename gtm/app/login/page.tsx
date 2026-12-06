import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { authProviders, currentUser, signIn } from "@/auth";
import { dbConfigured } from "@/lib/db";
import { LogoMark } from "@/components/ui";

export const dynamic = "force-dynamic";

async function passcodeLogin(form: FormData) {
  "use server";
  try {
    await signIn("passcode", { name: form.get("name"), email: form.get("email"), passcode: form.get("passcode"), redirectTo: "/" });
  } catch (e) {
    if (e instanceof AuthError) redirect("/login?error=passcode");
    throw e;
  }
}

async function googleLogin() {
  "use server";
  await signIn("google", { redirectTo: "/" });
}

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const ready = dbConfigured() && Boolean(process.env.AUTH_SECRET);
  if (ready && (await currentUser().catch(() => null))) redirect("/");
  const none = !authProviders.google && !authProviders.passcode;
  return (
    <div className="login">
      <div className="login-l">
        <div className="row" style={{ gap: 10 }}><LogoMark size={30} /><b style={{ fontSize: 16 }}>GTM 控制台</b></div>
        <div>
          <h1>Agent 选题、写稿、分发。人只看需要人看的那几篇。</h1>
          <p>每篇稿子都先过审稿闸：数字必须来自事实库，不点名，不夸张。低风险的过了冷静期自动发出，其余的等人批准。</p>
        </div>
        {!ready ? (
          <div className="note warn" style={{ maxWidth: 420 }}>
            还没配置完：需要 {!dbConfigured() ? "DATABASE_URL（Postgres）" : ""}{!dbConfigured() && !process.env.AUTH_SECRET ? " 和 " : ""}{!process.env.AUTH_SECRET ? "AUTH_SECRET" : ""}。见 README 的部署步骤。
          </div>
        ) : none ? (
          <div className="note warn" style={{ maxWidth: 420 }}>还没有开启任何登录方式：设置 TEAM_PASSCODE，或 AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET。</div>
        ) : (
          <div className="login-form">
            {authProviders.google ? (
              <form action={googleLogin}><button className="oauth" type="submit">使用 Google 登录</button></form>
            ) : null}
            {authProviders.google && authProviders.passcode ? <div className="or">或</div> : null}
            {authProviders.passcode ? (
              <form action={passcodeLogin} className="stack" style={{ gap: 8 }}>
                <input className="input" name="name" placeholder="你的名字" required />
                <input className="input" name="email" type="email" placeholder="工作邮箱" required />
                <input className="input" name="passcode" type="password" placeholder="团队口令" required />
                <button className="btn pri lg" type="submit">进入</button>
              </form>
            ) : null}
            {sp.error ? <div className="note err">{sp.error === "passcode" ? "口令不对，或邮箱不在允许的域名里" : "登录失败，请重试"}</div> : null}
          </div>
        )}
        <p className="fine">第一个登录的人自动成为管理员。</p>
      </div>
      <div className="login-r">
        <div className="grid-bg" />
        <div className="preview">
          {[
            ["X · 低风险", "Business work has no compiler. We build the checker. · 冷静期 1 小时 52 分"],
            ["LinkedIn · 待审", "数字不在事实库里：37%"],
            ["小红书 · 已排期", "会 CAD 的工程师，可以给 AI 出题 · 今晚 20:30 提醒手动发"],
            ["冷邮件 · 待审", "来自雷达信号 #412：某实验室在找企业工作流的 RL 环境"],
          ].map(([k, v]) => (
            <div key={v} className="box"><span className="faint" style={{ fontSize: 11.5 }}>{k}</span><span>{v}</span></div>
          ))}
        </div>
      </div>
    </div>
  );
}
