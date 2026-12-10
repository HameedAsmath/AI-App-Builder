"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CodeIcon, EyeIcon } from "lucide-react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { takePendingPrompt } from "@/lib/pending-prompt";
import type { Project } from "@/lib/types";

import { ChatPanel } from "./_components/chat-panel";
import { CodePanel } from "./_components/code-panel";
import { PreviewPanel } from "./_components/preview-panel";
import { ResizeHandle } from "./_components/resize-handle";
import { TopBar } from "./_components/top-bar";
import { useChat } from "./_components/use-chat";
import { useFiles } from "./_components/use-files";
import { usePublish } from "./_components/use-publish";
import { useSandbox } from "./_components/use-sandbox";

type Tab = "preview" | "code";

export function ProjectView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [tab, setTab] = useState<Tab>("preview");
  const [chatWidth, setChatWidth] = useState(400);
  const [reloadToken, setReloadToken] = useState(0);
  const userPickedTab = useRef(false); // don't auto-switch tabs if the user chose one during this run

  const publish = usePublish(id);

  const files = useFiles(id, () => {
    if (!userPickedTab.current) setTab("code");
  });

  const chat = useChat(id, {
    onPreview: (url) => sandbox.setPreviewUrl(url),
    onFileStart: files.onFileStart,
    onFileDelta: files.onFileDelta,
    onFileDone: files.onFileDone,
    onRunEnd: () => {
      setReloadToken((t) => t + 1);
      files.onRunEnd();
      publish.refresh();
      // The agent may have changed the project (e.g. turned on login) → refresh it
      api<Project>(`/projects/${id}`)
        .then(setProject)
        .catch(() => {});
    },
    onReset: files.onRunEnd, // clear the live code view of the dead attempt
  });

  const sandbox = useSandbox(id, chat.busy);

  // Load the project
  useEffect(() => {
    api<Project>(`/projects/${id}`)
      .then(setProject)
      .catch(() => router.push("/projects"));
  }, [id, router]);

  // A prompt typed on the projects page → send it once the sandbox is ready
  const { waking } = sandbox;
  const { send } = chat;
  useEffect(() => {
    if (waking) return;
    const prompt = takePendingPrompt(id);
    if (prompt) Promise.resolve().then(() => send(prompt));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when waking finishes
  }, [waking, id]);

  function sendMessage(text: string) {
    userPickedTab.current = false;
    chat.send(text);
  }

  function changeTab(next: Tab) {
    if (chat.busy) userPickedTab.current = true;
    setTab(next);
    if (next === "code" && files.files === null) files.loadTree();
  }

  return (
    <div className="flex h-screen flex-col bg-background">
      <TopBar
        project={project}
        previewUrl={sandbox.previewUrl}
        busy={chat.busy}
        publish={publish}
      />

      <div className="flex min-h-0 flex-1">
        <section
          aria-label="Chat"
          style={{ width: chatWidth }}
          className="flex min-w-0 shrink-0 flex-col bg-sidebar/40"
        >
          <ChatPanel
            messages={chat.messages}
            busy={chat.busy}
            waking={sandbox.waking}
            publishing={publish.status?.publishing ?? false}
            status={chat.status}
            plan={chat.plan}
            onSend={sendMessage}
            onStop={chat.canStop ? chat.stop : undefined}
            stopping={chat.stopping}
            connection={chat.connection}
          />
        </section>

        <ResizeHandle
          width={chatWidth}
          min={320}
          max={640}
          onChange={setChatWidth}
        />

        <section
          aria-label="Workspace"
          className="flex min-w-0 flex-1 flex-col"
        >
          <div className="flex h-11 shrink-0 items-center border-b px-2">
            <Tabs value={tab} onValueChange={(v) => changeTab(v as Tab)}>
              <TabsList>
                <TabsTrigger value="preview" className="px-3">
                  <EyeIcon />
                  Preview
                </TabsTrigger>
                <TabsTrigger value="code" className="px-3">
                  <CodeIcon />
                  Code
                  {files.live && (
                    <span
                      className="size-1.5 animate-pulse rounded-full bg-violet-500"
                      aria-label="Agent is writing code"
                    />
                  )}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {/* Both panels stay mounted so the iframe never reloads on tab switch */}
          <div className="relative min-h-0 flex-1">
            <div className={tab === "preview" ? "h-full" : "hidden"}>
              <PreviewPanel
                previewUrl={sandbox.previewUrl}
                waking={sandbox.waking}
                authEnabled={project?.auth_enabled ?? false}
                reloadToken={reloadToken}
              />
            </div>
            <div className={tab === "code" ? "h-full" : "hidden"}>
              <CodePanel files={files} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
