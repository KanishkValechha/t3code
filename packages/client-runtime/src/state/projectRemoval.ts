import {
  type EnvironmentId,
  isListedThreadLineage,
  type ProjectDeleteConfirmedThreads,
} from "@t3tools/contracts";

import type { EnvironmentProject, EnvironmentThreadShell } from "./models.ts";
import type { OlderSettled } from "./olderSettledThreads.ts";
import { mFallback, msg, plural, part } from "gt-i18n";
import type { M } from "gt-i18n";

export function planProjectRemoval<
  Thread extends Pick<EnvironmentThreadShell, "id" | "environmentId" | "projectId" | "lineage">,
>(
  options: {
    readonly members: ReadonlyArray<
      Pick<EnvironmentProject, "id" | "environmentId" | "title" | "workspaceRoot"> & {
        readonly environmentLabel?: string | null;
      }
    >;
    readonly groupMemberCount: number;
    readonly hasOtherMembers: boolean;
    readonly displayName: string;
    readonly threads: ReadonlyArray<Thread>;
    /** The members' threads this client does not hold: older settled threads its shell left out. */
    readonly unloadedThreadCount?: number;
    /** Where an environment's shell cut older settled threads, if it did, and their counts. */
    readonly olderSettled?: (environmentId: EnvironmentId) => OlderSettled | null;
  },
  resolve: M = mFallback,
) {
  const { members, groupMemberCount, hasOtherMembers, displayName, threads } = options;
  const memberKeys = new Set(members.map((member) => `${member.environmentId}:${member.id}`));
  const projectThreads = threads.filter((thread) =>
    memberKeys.has(`${thread.environmentId}:${thread.projectId}`),
  );
  // Taken with the message, so each delete covers only what this confirm counted.
  const confirmed = new Map(
    members.map((member): [string, ProjectDeleteConfirmedThreads] => {
      const older = options.olderSettled?.(member.environmentId) ?? null;
      return [
        `${member.environmentId}:${member.id}`,
        {
          threadIds: projectThreads.flatMap((thread) =>
            thread.environmentId === member.environmentId &&
            thread.projectId === member.id &&
            isListedThreadLineage(thread.lineage)
              ? [thread.id]
              : [],
          ),
          ...(older === null
            ? {}
            : { olderSettled: { before: older.before, count: older.counts.get(member.id) ?? 0 } }),
        },
      ];
    }),
  );
  const confirmedThreads = (
    member: Pick<EnvironmentProject, "environmentId" | "id">,
  ): ProjectDeleteConfirmedThreads =>
    confirmed.get(`${member.environmentId}:${member.id}`) ?? { threadIds: [] };
  // Side chats and subagents go with their parent but never show in thread lists.
  const threadCount =
    projectThreads.filter((thread) => isListedThreadLineage(thread.lineage)).length +
    (options.unloadedThreadCount ?? 0);
  const isWholeGroup = members.length === groupMemberCount;
  const targetKind = hasOtherMembers || !isWholeGroup ? "checkout" : "project";
  const singleMember = members.length === 1 ? members[0]! : null;
  const targetLabel = singleMember?.title ?? displayName;
  const confirmationMessage = [
    threadCount > 0
      ? targetKind === "checkout"
        ? resolve(
            msg`${plural(
              { count: threadCount },
              {
                one: part`Remove checkout "${{ label: targetLabel }}" and delete its ${{ count: threadCount }} thread?`,
                other: part`Remove checkout "${{ label: targetLabel }}" and delete its ${{ count: threadCount }} threads?`,
              },
            )}`,
          )
        : resolve(
            msg`${plural(
              { count: threadCount },
              {
                one: part`Remove project "${{ label: targetLabel }}" and delete its ${{ count: threadCount }} thread?`,
                other: part`Remove project "${{ label: targetLabel }}" and delete its ${{ count: threadCount }} threads?`,
              },
            )}`,
          )
      : targetKind === "checkout"
        ? resolve(msg`Remove checkout "${{ label: targetLabel }}"?`)
        : resolve(msg`Remove project "${{ label: targetLabel }}"?`),
    ...(singleMember
      ? [
          resolve(msg`Path: ${{ path: singleMember.workspaceRoot }}`),
          ...(singleMember.environmentLabel
            ? [resolve(msg`Environment: ${{ environment: singleMember.environmentLabel }}`)]
            : []),
        ]
      : [resolve(msg`This removes ${{ count: members.length }} grouped project entries.`)]),
    ...(threadCount > 0
      ? [
          resolve(
            msg(
              "Those threads and any archived threads are deleted from T3 Code. Provider sessions are kept.",
            ),
          ),
        ]
      : [
          resolve(
            msg("Any archived threads are deleted from T3 Code. Provider sessions are kept."),
          ),
        ]),
    isWholeGroup && !hasOtherMembers
      ? resolve(msg("This removes only the project entries, not the files on disk."))
      : resolve(msg("Other entries in this grouped project are unaffected.")),
    resolve(msg("This action cannot be undone.")),
  ].join("\n");

  return { projectThreads, isWholeGroup, targetKind, confirmationMessage, confirmedThreads };
}
