import { ButtonLink, Notice, Page, TopBar } from "@/components/ui";
import { Spot } from "@/components/ui/Art";

export default function NotFound() {
  return (
    <Page>
      <TopBar />
      <Notice art={<Spot name="empty" className="w-full" />} title="There is no page here">
        <p className="m-0 text-[17px] text-mute">The address may have a typo, or the page has moved. Your notes are safe.</p>
        <div className="flex flex-wrap justify-center gap-2.5">
          <ButtonLink href="/" kind="primary" after="arrow">Start a session</ButtonLink>
          <ButtonLink href="/knowledge/">Open your knowledge</ButtonLink>
        </div>
      </Notice>
    </Page>
  );
}
