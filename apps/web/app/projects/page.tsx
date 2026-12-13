"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { LogOutIcon } from "lucide-react";
import { toast } from "sonner";

import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api";
import { nameFromPrompt, savePendingPrompt } from "@/lib/pending-prompt";
import type { Project } from "@/lib/types";

import { NewProjectDialog } from "./_components/new-project-dialog";
import { ProjectCard } from "./_components/project-card";
import { PromptBox } from "./_components/prompt-box";
import { SupabasePill } from "./_components/supabase-pill";

export default function ProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[] | null>(null);

  // Load projects. proxy.ts already sent logged-out visitors to /login before this page rendered.
  useEffect(() => {
    api<Project[]>("/projects")
      .then(setProjects)
      .catch(async (err) => {
        if (err instanceof ApiError && err.status === 401) {
          // The cookie looked valid but the API rejected it: clear it first, or the proxy
          // would send /login straight back here (a redirect loop)
          await api("/auth/logout", { method: "POST" }).catch(() => {});
          router.replace("/login");
        } else {
          setProjects([]);
          toast.error("Could not load your projects. Please refresh.");
        }
      });
  }, [router]);

  async function createProject(name: string) {
    const project = await api<Project>("/projects", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    router.push(`/projects/${project.id}`);
  }

  // From the prompt box: create, remember the prompt, open → the workspace sends it
  async function startFromPrompt(prompt: string) {
    try {
      const project = await api<Project>("/projects", {
        method: "POST",
        body: JSON.stringify({ name: nameFromPrompt(prompt) }),
      });
      savePendingPrompt(project.id, prompt);
      router.push(`/projects/${project.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create the project");
    }
  }

  async function deleteProject(id: string) {
    try {
      await api(`/projects/${id}`, { method: "DELETE" });
      setProjects((prev) => prev?.filter((p) => p.id !== id) ?? null);
      toast.success("Project deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the project");
      throw err;
    }
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login"); // replace: Back shouldn't return to a page that needs login
  }

  const live = projects?.filter((p) => p.published_url).length ?? 0;

  return (
    <div className="relative min-h-screen">
      {/* Soft background glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] bg-[radial-gradient(ellipse_at_top,color-mix(in_oklch,var(--color-violet-500)_14%,transparent),transparent_65%)]"
      />

      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Logo />
          <div className="flex items-center gap-2">
            <SupabasePill />
            <ThemeToggle />
            <Button variant="ghost" size="icon-sm" aria-label="Log out" onClick={logout}>
              <LogOutIcon />
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        {/* Hero */}
        <section className="py-12 text-center sm:py-16">
          <motion.h1
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="text-3xl font-semibold tracking-tight sm:text-4xl"
          >
            What will you build today?
          </motion.h1>
          <p className="mt-2 text-muted-foreground">Describe an app and watch it come to life.</p>
          <div className="mt-8">
            <PromptBox onStart={startFromPrompt} />
          </div>
        </section>

        {/* Projects */}
        <section aria-labelledby="projects-heading">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <h2 id="projects-heading" className="text-lg font-semibold">
                Your projects
              </h2>
              {projects && (
                <p className="text-sm text-muted-foreground">
                  {projects.length} project{projects.length === 1 ? "" : "s"}
                  {live > 0 && ` · ${live} live`}
                </p>
              )}
            </div>
            <NewProjectDialog onCreate={createProject} />
          </div>

          {!projects ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="overflow-hidden rounded-xl border">
                  <Skeleton className="h-32 rounded-none" />
                  <div className="space-y-2 p-4">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/3" />
                    <Skeleton className="h-8 w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-xl border border-dashed px-6 py-14 text-center">
              <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/15 to-orange-400/15 text-2xl">
                ✨
              </div>
              <p className="font-medium">No projects yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Type an idea above to create your first app.
              </p>
            </div>
          ) : (
            <motion.div layout className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <AnimatePresence initial={true}>
                {projects.map((p, i) => (
                  <ProjectCard key={p.id} project={p} index={i} onDelete={deleteProject} />
                ))}
              </AnimatePresence>
            </motion.div>
          )}
        </section>
      </main>
    </div>
  );
}
