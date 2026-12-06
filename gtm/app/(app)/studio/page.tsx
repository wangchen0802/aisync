import { aiEnabled } from "@/lib/agents";
import { Studio } from "@/components/forms";

export const metadata = { title: "写稿" };

export default async function StudioPage({ searchParams }: { searchParams: Promise<{ brief?: string; channels?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <div className="ph">
        <div>
          <h1>写稿</h1>
          <p>给一个想法，agent 按每个渠道的写法各写一篇，写完直接过审稿闸进队列。一个想法改写到多个渠道，比每个渠道各想一个更省力。</p>
        </div>
      </div>
      <Studio ai={aiEnabled()} initialBrief={sp.brief ?? ""} initialChannels={sp.channels ? sp.channels.split(",") : undefined} />
    </>
  );
}
