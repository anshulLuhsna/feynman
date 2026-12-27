"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { Alert, Icon, IconLink, Logo, Page, ThemeToggle, type IconName } from "@/components/ui";
import { Choice, Connection, Dialog, SlowToast, Toast, ToastSpot, Trouble, useSlow } from "@/components/ui/Trouble";
import { Doodles } from "@/components/ui/Doodles";
import { addFile, addLink, createSession } from "@/lib/api";
import type { Material } from "@/lib/contract";
import { fileSize, kindOf, problemOf, type Problem } from "@/lib/problem";
import { forSession, loadSettings } from "@/lib/settings";
import { splitTopic } from "@/lib/text";
import { Dictation } from "@/lib/voice/dictation";

const TOPICS = ["Photosynthesis", "Supply and demand", "What makes a chord sound sad", "Why the Roman Empire fell"];
const ACCEPT = ".pdf,.md,.markdown,.txt,.csv,.docx,.pptx,.png,.jpg,.jpeg,.webp";
const SHOWN = 3; // chips before "+N more files"
const MAX_FILES = 20;
const MAX_SIZE = 15 * 1024 * 1024;

type Item = { key: number; name: string; material?: Material };
/** A file or a link that could not be added. `detail` says why. */
type Failed = { name: string; detail: string; tooBig?: boolean; url?: string };

const isLink = (text: string) => /^(https?:\/\/|www\.)\S+$/i.test(text.trim());

function itemIcon({ name, material }: Item): IconName {
  if (material?.kind === "link" || isLink(name)) return "globe";
  if (/\.(png|jpe?g|webp)$/i.test(name)) return "image";
  return /\.(md|markdown)$/i.test(name) ? "hash" : "file";
}

export function Home() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false); // the big card, once there is a topic or a file
  const [items, setItems] = useState<Item[]>([]);
  const [all, setAll] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [badFiles, setBadFiles] = useState<Failed[]>([]);
  const [badLinks, setBadLinks] = useState<Failed[]>([]);
  const [trouble, setTrouble] = useState<{ problem: Problem; retry: () => void } | null>(null);
  const [listening, setListening] = useState(false);
  const [starting, setStarting] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [menu, setMenu] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const dictation = useRef<Dictation | null>(null);
  const nextKey = useRef(0);

  const card = open || items.length > 0;
  const reading = items.some((item) => !item.material);
  const typed = !listening && text.trim() !== "";

  const problem = (message: string) => setProblems((old) => [...old.filter((m) => m !== message), message].slice(-3));

  // ---------- context ----------

  const add = useCallback((name: string, load: () => Promise<Material>, onFail: (problem: Problem) => void) => {
    const key = nextKey.current++;
    setItems((old) => [...old, { key, name }]);
    load()
      .then((material) => setItems((old) => old.map((item) => (item.key === key ? { ...item, name: material.name, material } : item))))
      .catch((error) => {
        setItems((old) => old.filter((item) => item.key !== key));
        const found = problemOf(error);
        const kind = kindOf(found);
        if (kind === "plain") onFail(found);
        else if (kind === "offline") problem(found.message);
        else setTrouble({ problem: found, retry: () => add(name, load, onFail) });
      });
  }, []);

  const addFiles = useCallback((files: Iterable<File>) => {
    const room = MAX_FILES - items.length;
    const list = [...files];
    if (list.length > room) problem(`You can add up to ${MAX_FILES} files and links.`);
    list.slice(0, Math.max(0, room)).forEach((file) => {
      const fail = (detail: string, tooBig = false) => setBadFiles((old) => [...old, { name: file.name, detail, tooBig }]);
      if (file.size > MAX_SIZE) fail(`${fileSize(file.size)} · the limit is 15 MB`, true);
      else {
        add(file.name, () => addFile(file), (why) => {
          if (why.code === "too_big") fail(`${fileSize(file.size)} · the limit is 4 MB`, true);
          else fail(why.message);
        });
      }
    });
  }, [add, items.length]);

  const addUrl = useCallback((url: string) => {
    if (items.length >= MAX_FILES) return problem(`You can add up to ${MAX_FILES} files and links.`);
    const name = url.trim().replace(/^https?:\/\/(www\.)?/, "");
    add(name, () => addLink(url), (why) => setBadLinks((old) => [...old, { name, detail: why.message, url }]));
  }, [add, items.length]);

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDropping(false);
    if (event.dataTransfer.files.length) return addFiles(event.dataTransfer.files);
    const dropped = (event.dataTransfer.getData("text/uri-list") || event.dataTransfer.getData("text/plain")).trim();
    if (isLink(dropped)) addUrl(dropped.split("\n")[0]);
  };

  const onPaste = (event: ClipboardEvent) => {
    const pasted = event.clipboardData.getData("text/plain");
    if (event.clipboardData.files.length) addFiles(event.clipboardData.files);
    else if (isLink(pasted)) addUrl(pasted);
    else return;
    event.preventDefault();
  };

  // ---------- voice ----------

  const talk = useCallback(async () => {
    if (dictation.current) return;
    setProblems([]);
    const mine = new Dictation({
      onText: (said) => {
        setText(said);
        setOpen(true);
      },
      onEnd: (error) => {
        dictation.current = null;
        setListening(false);
        if (!error) return;
        if (["plain", "offline", "voice"].includes(kindOf(error))) problem(error.message);
        else setTrouble({ problem: error, retry: () => void talk() });
      },
    });
    dictation.current = mine;
    setListening(true);
    try {
      await mine.start();
    } catch (error) {
      dictation.current = null;
      setListening(false);
      problem((error as Error).message);
    }
  }, []);

  const mic = () => (dictation.current ? dictation.current.done() : void talk());

  useEffect(() => {
    const busy = (target: EventTarget | null) =>
      target instanceof HTMLElement && !!target.closest("input, textarea, button, a, select, [role=menu]");
    let held = false;
    const down = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat || busy(event.target)) return held && event.preventDefault();
      event.preventDefault();
      held = true;
      void talk();
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== "Space" || !held) return;
      held = false;
      dictation.current?.done();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      dictation.current?.cancel();
      dictation.current = null;
    };
  }, [talk]);

  // ---------- start ----------

  const start = async () => {
    const ready = items.flatMap((item) => (item.material ? [item.material] : []));
    const { topic, goal } = splitTopic(text);
    const name = topic || ready[0]?.name.replace(/\.\w{2,8}$/, "").replace(/[-_]+/g, " ");
    if (!name || reading || starting) return;
    dictation.current?.cancel();
    setStarting(true);
    setProblems([]);
    try {
      const session = await createSession({
        topic: name, goal, material_ids: ready.map((m) => m.id), settings: forSession(loadSettings()),
      });
      router.push(`/session/?id=${session.id}`);
    } catch (error) {
      setStarting(false);
      const found = problemOf(error);
      if (["plain", "offline"].includes(kindOf(found))) problem(found.message);
      else setTrouble({ problem: found, retry: () => void start() });
    }
  };

  const [slow, hideSlow] = useSlow(starting);

  const attach = (
    <Attach open={menu} setOpen={setMenu} onFiles={() => picker.current?.click()} onLink={addUrl} />
  );

  return (
    <Page>
      <div
        className="flex flex-1 flex-col"
        onPaste={onPaste}
        onDragOver={(event) => {
          event.preventDefault();
          setDropping(true);
        }}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setDropping(false)}
        onDrop={onDrop}
      >
        <header className="flex items-center justify-between gap-4 px-10 py-5 max-sm:px-4">
          <Link href="/" className="flex h-11 items-center gap-2.5 text-ink no-underline hover:text-ink">
            <Logo size={30} />
            <span className="font-display text-[24px] font-semibold tracking-[-0.01em]">Feynman</span>
          </Link>
          <nav aria-label="Main" className="flex items-center gap-2">
            <Link href="/knowledge/" className="inline-flex h-11 items-center gap-2 rounded-xl px-3.5 text-[15px] font-semibold text-ink2 no-underline hover:bg-sand hover:text-ink2">
              <Icon name="graph" size={18} />
              <span className="max-[430px]:sr-only">Knowledge</span>
            </Link>
            <ThemeToggle />
            <IconLink icon="sliders" label="Settings" href="/settings/" />
          </nav>
        </header>
        <Connection />

        <main className="relative flex flex-1 items-center justify-center overflow-hidden px-6 pb-24 pt-10">
          <Doodles />
          <div className="relative flex w-full max-w-[880px] flex-col items-center gap-9 text-center">
            <div className="flex flex-col items-center gap-4">
              <h1 className="m-0 text-[76px] leading-[1.02] tracking-[-0.03em] text-ink [text-wrap:balance] max-md:text-[52px] max-sm:text-[42px]">
                What do you want to <em className="font-medium italic text-blue">understand</em>&nbsp; ?
              </h1>
              <p className="m-0 max-w-[520px] text-[19px] leading-[1.6] text-mute [text-wrap:pretty]">
                If you cannot say it plainly, you do not own it yet.
              </p>
            </div>

            {card ? (
              <div className={`flex w-full max-w-[760px] flex-col gap-[18px] rounded-[28px] border bg-card p-6 text-left shadow-soft ${dropping ? "border-blue" : "border-line"}`}>
                <label htmlFor="topic" className="sr-only">What do you want to learn?</label>
                <textarea
                  id="topic"
                  rows={2}
                  value={text}
                  maxLength={600}
                  placeholder={listening ? "Listening…" : "What do you want to learn from these?"}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void start();
                    }
                  }}
                  className="w-full resize-none border-0 bg-transparent px-1 text-[22px] font-medium leading-[1.5] text-ink [field-sizing:content] [outline-offset:6px]"
                />
                {items.length > 0 && (
                  <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))]">
                    {(all || items.length <= SHOWN + 1 ? items : items.slice(0, SHOWN)).map((item) => (
                      <FileChip key={item.key} item={item} onRemove={() => setItems((old) => old.filter((x) => x.key !== item.key))} />
                    ))}
                    {!all && items.length > SHOWN + 1 && (
                      <button
                        type="button"
                        aria-label={`Show ${items.length - SHOWN} more files`}
                        onClick={() => setAll(true)}
                        className="flex h-12 min-w-0 items-center gap-2.5 rounded-xl border border-dashed border-edge bg-bg px-3 text-left text-[14px] font-semibold text-ink2"
                      >
                        <span className="flex h-[30px] w-[30px] flex-none items-center justify-center rounded-lg bg-blue-tint text-[13px] font-bold text-blue-deep">
                          +{items.length - SHOWN}
                        </span>
                        <span>more files</span>
                      </button>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-[18px]">
                  {attach}
                  <div className="flex items-center gap-3">
                    {listening && <span className="text-[14px] font-semibold text-ink">Listening… pause to finish</span>}
                    <button
                      type="button"
                      aria-label={listening ? "Stop listening" : "Talk again"}
                      aria-pressed={listening}
                      onClick={mic}
                      className={`relative flex h-14 w-14 items-center justify-center rounded-full border-2 border-blue ${listening ? "bg-blue text-white" : "bg-card text-blue hover:bg-blue-tint"}`}
                    >
                      {listening && <Ring />}
                      <Icon name="mic" size={24} />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void start();
                }}
                className={`flex w-full max-w-[760px] items-center gap-2.5 rounded-full border bg-card py-2.5 pl-3 pr-2.5 shadow-soft ${dropping ? "border-blue" : "border-line"}`}
              >
                {attach}
                <label htmlFor="topic" className="sr-only">What do you want to learn?</label>
                <input
                  id="topic"
                  type="text"
                  autoComplete="off"
                  value={text}
                  maxLength={600}
                  placeholder={listening ? "Listening…" : "Say it, or type a topic"}
                  onChange={(event) => setText(event.target.value)}
                  className="h-12 min-w-0 flex-1 border-0 bg-transparent px-1.5 text-[19px] text-ink outline-none"
                />
                <button
                  type={typed ? "submit" : "button"}
                  aria-label={typed ? "Start" : listening ? "Stop listening" : "Start talking"}
                  disabled={starting}
                  onClick={typed ? undefined : mic}
                  className="relative flex h-16 w-16 flex-none items-center justify-center rounded-full border-0 bg-blue text-white hover:bg-blue-hover disabled:opacity-60"
                >
                  {listening && <Ring />}
                  <Icon name={typed ? "arrow" : "mic"} size={26} />
                </button>
              </form>
            )}

            <span className="-mt-5 inline-flex items-center gap-2 text-[14px] text-mute">
              <Icon name="upload" />
              {dropping ? "Drop it here" : "Drop PDFs, notes, images or links anywhere"}
            </span>

            {problems.length > 0 && (
              <div className="-mt-3 flex w-full max-w-[760px] flex-col gap-2.5">
                {problems.map((message) => <Alert key={message}>{message}</Alert>)}
              </div>
            )}

            {card ? (
              <button
                type="button"
                onClick={start}
                disabled={starting || reading || (!text.trim() && !items.length)}
                className="inline-flex h-14 items-center justify-center gap-2 self-center whitespace-nowrap rounded-full border border-blue bg-blue px-9 text-[17px] font-semibold text-white hover:bg-blue-hover disabled:opacity-60"
              >
                <span>{starting ? "Starting…" : reading ? "Reading your files…" : "Start"}</span>
                {!starting && !reading && <Icon name="arrow" size={20} />}
              </button>
            ) : (
              <div className="flex flex-col items-center gap-3.5">
                <span aria-hidden="true" className="text-[14px]"><br /></span>
                <div role="group" aria-label="Suggested topics" className="flex flex-wrap justify-center gap-2.5">
                  {TOPICS.map((topic) => (
                    <button
                      key={topic}
                      type="button"
                      onClick={() => {
                        setText(topic);
                        setOpen(true);
                      }}
                      className="inline-flex h-11 items-center whitespace-nowrap rounded-full border border-line bg-card px-[18px] text-[15px] font-medium text-ink2 transition-colors duration-300 hover:border-edge"
                    >
                      {topic}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </main>

        <footer className="flex flex-wrap justify-center gap-7 px-6 pb-8 text-[14px] text-mute">
          <span className="inline-flex items-center gap-2">
            <kbd className="rounded-[6px] border border-blue bg-blue px-2 py-0.5 font-mono text-[12px] text-white">Space</kbd>
            Hold to talk
          </span>
        </footer>
        <input
          ref={picker}
          type="file"
          multiple
          accept={ACCEPT}
          hidden
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        {badFiles.length > 0 && (
          <BadFiles
            files={badFiles}
            onClose={() => setBadFiles([])}
            onChoose={() => {
              setBadFiles([]);
              picker.current?.click();
            }}
          />
        )}
        {trouble && (
          <Trouble
            problem={trouble.problem}
            saved="What you typed and added is still here, so you can try that again."
            onRetry={() => {
              setTrouble(null);
              trouble.retry();
            }}
            onClose={() => setTrouble(null)}
          />
        )}
        <ToastSpot>
          {slow && <SlowToast onClose={hideSlow}>Your session is taking longer than usual to start. It opens as soon as it is ready.</SlowToast>}
          {badLinks.length > 0 && (
            <BadLinks
              links={badLinks}
              others={items.length}
              onClose={() => setBadLinks([])}
              onRetry={() => {
                setBadLinks([]);
                badLinks.forEach((link) => addUrl(link.url!));
              }}
            />
          )}
        </ToastSpot>
      </div>
    </Page>
  );
}

function BadFiles({ files, onClose, onChoose }: { files: Failed[]; onClose: () => void; onChoose: () => void }) {
  const one = files.length === 1;
  return (
    <Dialog
      tone="red" icon="badFile" onClose={onClose}
      title={one ? "That file didn’t make it" : `${files.length} files didn’t make it`}
      text={files.every((f) => f.tooBig)
        ? `${one ? "It’s" : "They’re"} bigger than Feynman can read in one go. Try a shorter version, or export the slides as a PDF.`
        : `Feynman can’t read ${one ? "it as it is. Try another copy, or export it" : "them as they are. Try other copies, or export them"} as a PDF.`}
      actions={<>
        <Choice big onClick={onClose}>{one ? "Skip it" : "Skip them"}</Choice>
        <Choice big autoFocus look="primary" onClick={onChoose}>Choose another file</Choice>
      </>}
    >
      <div className="flex max-h-[240px] flex-col gap-2 overflow-y-auto">
        {files.map((file, i) => (
          <div key={i} className="flex items-center gap-3 rounded-xl border border-red bg-red-tint px-3.5 py-3 text-red-text">
            <Icon name="badFile" size={20} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[15px] font-semibold text-ink">{file.name}</span>
              <span className="text-[13px] [overflow-wrap:anywhere]">{file.detail}</span>
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  );
}

function BadLinks({ links, others, onClose, onRetry }: { links: Failed[]; others: number; onClose: () => void; onRetry: () => void }) {
  const [all, setAll] = useState(false);
  const total = links.length + others;
  return (
    <Toast
      tone="info" icon="link" onClose={onClose}
      title={total === 1 ? "Couldn’t open that link" : `Couldn’t open ${links.length} of ${total} sources`}
      actions={<>
        <Choice onClick={() => setAll(!all)}>{all ? "Hide" : "See which"}</Choice>
        <Choice look="quiet" icon="refresh" onClick={onRetry}>Retry {links.length === 1 ? "it" : "those"}</Choice>
      </>}
    >
      {others ? `The study doc will use the other${others > 1 ? ` ${others}` : ""}.` : "You can go on without it, or save the page as a PDF and add that."}
      {all && (
        <ul className="m-0 mt-2 flex max-h-[180px] list-none flex-col gap-1.5 overflow-y-auto p-0">
          {links.map((link, i) => <li key={i}><strong>{link.name}</strong><br />{link.detail}</li>)}
        </ul>
      )}
    </Toast>
  );
}

function Ring() {
  return (
    <span
      aria-hidden="true"
      className="absolute -inset-2 rounded-full border-2 border-blue opacity-30"
      style={{ animation: "fy-ring 1.6s cubic-bezier(0.45,0,0.55,1) infinite" }}
    />
  );
}

function FileChip({ item, onRemove }: { item: Item; onRemove: () => void }) {
  return (
    <div className="flex h-12 min-w-0 items-center gap-2.5 rounded-xl border border-line bg-bg pl-3 pr-2">
      <span className="flex h-[30px] w-[30px] flex-none items-center justify-center rounded-lg bg-blue-tint text-blue-deep">
        <Icon name={itemIcon(item)} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col leading-[1.3]">
        <span className="truncate text-[14px] font-semibold">{item.name}</span>
        <span className={`text-[12px] text-mute ${item.material ? "" : "animate-pulse"}`}>{item.material?.detail ?? "Reading"}</span>
      </span>
      <button
        type="button"
        aria-label={`Remove ${item.name}`}
        onClick={onRemove}
        className="flex h-9 w-9 items-center justify-center rounded-lg border-0 bg-transparent text-mute hover:bg-sand"
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

function Attach({ open, setOpen, onFiles, onLink }: {
  open: boolean;
  setOpen: (open: boolean) => void;
  onFiles: () => void;
  onLink: (url: string) => void;
}) {
  const [url, setUrl] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open, setOpen]);
  const addUrl = () => {
    if (!url.trim()) return;
    onLink(url);
    setUrl("");
    setOpen(false);
  };
  return (
    <div ref={box} className="relative flex-none">
      <button
        type="button"
        aria-label="Add files, links or images"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-bg text-ink2 hover:border-edge"
      >
        <Icon name="clip" size={20} />
      </button>
      {open && (
        <div className="absolute left-0 top-[56px] z-10 flex w-[320px] max-w-[80vw] flex-col gap-2 rounded-[20px] border border-line bg-card p-3 text-left shadow-soft">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onFiles();
            }}
            className="flex h-11 items-center gap-2.5 rounded-xl border-0 bg-transparent px-3 text-[15px] font-semibold text-ink2 hover:bg-sand"
          >
            <Icon name="upload" size={18} />
            Upload files or images
          </button>
          <div className="flex items-center gap-2 border-t border-line pt-2">
            <input
              type="url"
              aria-label="Link"
              value={url}
              placeholder="Paste a link"
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                addUrl();
              }}
              onPaste={(event) => event.stopPropagation()}
              className="h-10 min-w-0 flex-1 rounded-xl border border-edge bg-bg px-3 text-[15px] text-ink"
            />
            <button type="button" onClick={addUrl} className="h-10 rounded-xl border border-blue bg-blue px-3.5 text-[15px] font-semibold text-white hover:bg-blue-hover">
              Add
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
