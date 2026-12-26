import type { AICompletionRequest, AICompletionResult, AIProvider } from "@football-reporter/ai";
import {
  and,
  createDb,
  editorialPolicies,
  eq,
  evidence,
  inArray,
  newsItems,
  processingJobs,
  publications,
  reports,
  seedReferenceData,
  sourceFetchLogs,
  sources,
  sql,
  stories,
  storyNewsItems,
} from "@football-reporter/database";
import type { FetchResult, SourceConfig, SourceProvider } from "@football-reporter/news-sources";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { classifyNewsItemById } from "../src/jobs/classify-news-item";
import { collectSourceOnce, findUnqueuedNewsItemIds } from "../src/jobs/collect-source";
import { deduplicateNewsItemById } from "../src/jobs/deduplicate-news-item";
import { evaluateStoryEvidence } from "../src/jobs/evaluate-story-evidence";
import { generateReportForStory } from "../src/jobs/generate-report";
import { matchNewsItemToStory } from "../src/jobs/match-story";
import { normalizeNewsItemById } from "../src/jobs/normalize-news-item";
import { findDueSources } from "../src/jobs/schedule-sources";
import { publishReportById } from "../src/jobs/publish-report";
import { validateReportById } from "../src/jobs/validate-report";

const { db, client } = createDb();
const createdSourceIds: string[] = [];
const createdStoryIds: string[] = [];

const REPORT_BODY = `Arsenal have confirmed the signing of the Spain midfielder, with the club announcing the move on its official channels on Tuesday afternoon.

The announcement ends several weeks of reporting about the player's future. Both clubs have now published statements, and the player has been registered in time to be available for selection this weekend.

The club said the deal runs to the summer of 2029. No figure was disclosed in either statement, and neither club has commented on the structure of the payment beyond confirming that terms were agreed between them.`;

/** A feed that can be made to fail, so a source outage can be driven on demand (Flow D). */
class ScriptedProvider implements SourceProvider {
  private readonly scripts = new Map<string, Array<() => FetchResult>>();

  supports(sourceType: string): boolean {
    return sourceType === "rss";
  }

  script(endpointUrl: string, steps: Array<() => FetchResult>) {
    this.scripts.set(endpointUrl, steps);
  }

  async fetchItems(source: SourceConfig): Promise<FetchResult> {
    const steps = this.scripts.get(source.endpointUrl);
    const next = steps?.shift();
    if (!next) {
      return { notModified: true, httpStatus: 304, items: [] };
    }
    return next();
  }
}

function feedItem(options: {
  url: string;
  title: string;
  description: string;
  publishedAt?: Date;
}) {
  return {
    externalId: options.url,
    originalUrl: options.url,
    title: options.title,
    description: options.description,
    author: null,
    leadImageUrl: null,
    publishedAt: options.publishedAt ?? new Date(),
    metadata: {},
  };
}

/** Answers every AI task deterministically; no network call is ever made. */
function createStubAiProvider(options: { confirmationStatus?: string } = {}): AIProvider {
  return {
    name: "stub",
    modelName: "stub-model",
    isConfigured: () => true,
    async complete(request: AICompletionRequest): Promise<AICompletionResult> {
      if (request.task === "classification") {
        const title = /Title:\s*(.+)/.exec(request.userPrompt)?.[1] ?? "";
        return {
          text: JSON.stringify({
            category: "transfers",
            isTransferStory: true,
            transferStage: title.toLowerCase().includes("confirm") ? "official" : "negotiations",
            clubNames: ["Arsenal"],
            playerNames: [],
            competitionNames: [],
            importanceHint: 80,
            isMajorGlobalNews: false,
            summary: "Stubbed classification.",
          }),
          provider: "stub",
          modelName: "stub-model",
        };
      }

      if (request.task === "verification") {
        const newsItemIds = [...request.userPrompt.matchAll(/News item id:\s*([\da-f-]{36})/g)].map(
          (match) => match[1] as string,
        );
        return {
          text: JSON.stringify({
            evidenceLevel: "official",
            claims: newsItemIds.map((id) => ({
              text: "Arsenal have confirmed the signing.",
              newsItemIds: [id],
              evidenceLevel: "official",
              confidence: 0.95,
              reason: "Club announcement.",
            })),
            conflicts: [],
            reason: "Stubbed verification.",
          }),
          provider: "stub",
          modelName: "stub-model",
        };
      }

      if (request.task === "editorial-review") {
        return {
          text: JSON.stringify({
            pass: true,
            misleadingHeadline: false,
            attributionOk: true,
            copiedFromSource: false,
            issues: [],
            reason: "Stubbed review.",
          }),
          provider: "stub",
          modelName: "stub-model",
        };
      }

      const evidenceIds = [...request.userPrompt.matchAll(/Evidence id:\s*([\da-f-]{36})/g)].map(
        (match) => match[1] as string,
      );

      return {
        text: JSON.stringify({
          title: "Arsenal confirm the signing of their Spain midfielder",
          slug: `arsenal-confirm-signing-${Date.now()}${Math.floor(Math.random() * 1000)}`,
          summary:
            "Arsenal have announced the signing of the Spain midfielder, with both clubs publishing statements confirming the move on Tuesday.",
          body: REPORT_BODY,
          category: "transfers",
          reportType: "transfer_update",
          confirmationStatus: options.confirmationStatus ?? "official",
          relatedEntities: [{ type: "team", name: "Arsenal" }],
          claims: [
            {
              text: "Arsenal have confirmed the signing.",
              evidenceIds,
              status: options.confirmationStatus ?? "official",
            },
          ],
          publishEligible: true,
          rejectionReasons: [],
        }),
        provider: "stub",
        modelName: "stub-model",
      };
    },
  };
}

async function createSource(options: {
  name: string;
  reliability: string;
  intervalSeconds?: number;
}) {
  const slug = `${options.name.toLowerCase().replaceAll(/\W+/g, "-")}-${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const [row] = await db
    .insert(sources)
    .values({
      name: options.name,
      baseUrl: `https://${slug}.example.com`,
      sourceType: "rss",
      endpointUrl: `https://${slug}.example.com/feed.xml`,
      reliabilityLevel: options.reliability,
      licenseType: "public_rss",
      collectionIntervalSeconds: options.intervalSeconds ?? 900,
    })
    .returning({ id: sources.id, endpointUrl: sources.endpointUrl });

  if (!row) {
    throw new Error("Failed to insert test source");
  }
  createdSourceIds.push(row.id);
  return row;
}

/** Drives one news item through every pipeline stage, exactly as the queue chain does. */
async function runPipeline(newsItemId: string, aiProvider: AIProvider) {
  await normalizeNewsItemById(db, newsItemId);
  const deduped = await deduplicateNewsItemById(db, newsItemId);
  if (deduped.isDuplicate) {
    return { duplicate: true as const, storyId: null };
  }

  await classifyNewsItemById(db, newsItemId, { aiProvider });
  const matched = await matchNewsItemToStory(db, newsItemId);
  if (matched.storyId) {
    createdStoryIds.push(matched.storyId);
    await evaluateStoryEvidence(db, matched.storyId, { aiProvider });
  }
  return { duplicate: false as const, storyId: matched.storyId };
}

describe("End-to-end flows A–E", () => {
  beforeAll(async () => {
    await seedReferenceData(db);
    // Transfers publish automatically once the evidence is official, so Flow A can run
    // through to the public site without a human in the loop.
    await db
      .update(editorialPolicies)
      .set({
        requiresManualReview: false,
        automaticPublishEnabled: true,
        minimumEvidenceLevel: "official",
        globalKillSwitch: false,
      })
      .where(eq(editorialPolicies.category, "transfers"));
  });

  afterAll(async () => {
    await db
      .update(editorialPolicies)
      .set({
        requiresManualReview: true,
        automaticPublishEnabled: false,
        minimumEvidenceLevel: "official",
        globalKillSwitch: false,
      })
      .where(eq(editorialPolicies.category, "transfers"));

    if (createdStoryIds.length > 0) {
      await db.delete(stories).where(inArray(stories.id, createdStoryIds));
    }
    for (const sourceId of createdSourceIds) {
      await db.delete(sources).where(eq(sources.id, sourceId));
    }
    await client.end();
  });

  it("Flow A: collects, classifies, groups, verifies, reports and publishes an article", async () => {
    const provider = new ScriptedProvider();
    const source = await createSource({ name: "Official Club Feed A", reliability: "official" });
    const url = `https://official-a.example.com/confirmed-${Date.now()}`;

    provider.script(source.endpointUrl, [
      () => ({
        notModified: false,
        httpStatus: 200,
        items: [
          feedItem({
            url,
            title: "Arsenal confirm the signing of Spain midfielder on a four-year deal",
            description:
              "The club has announced the signing of the Spain international, who has signed a contract to the summer of 2029.",
          }),
        ],
      }),
    ]);

    const collected = await collectSourceOnce(db, [provider], source.id);
    expect(collected.itemsCreated).toBe(1);

    const newsItemId = collected.createdNewsItemIds[0] as string;
    const aiProvider = createStubAiProvider();
    const { storyId } = await runPipeline(newsItemId, aiProvider);
    expect(storyId).toBeTruthy();

    const generated = await generateReportForStory(db, storyId as string, { aiProvider });
    expect(generated.reportId).toBeTruthy();

    const reportId = generated.reportId as string;
    const validated = await validateReportById(db, reportId, { aiProvider });

    expect(validated.validation.autoPublishEligible).toBe(true);
    expect(validated.editorialStatus).toBe("APPROVED");

    const published = await publishReportById(db, reportId, {
      trigger: "automatic",
      siteUrl: "https://news.example.com",
    });
    expect(published.published).toBe(true);

    // The article now satisfies the predicate every public endpoint filters on.
    const [visible] = await db
      .select({ slug: reports.slug })
      .from(reports)
      .innerJoin(publications, eq(publications.reportId, reports.id))
      .where(
        and(
          eq(reports.id, reportId),
          eq(reports.publicationStatus, "PUBLISHED"),
          inArray(reports.editorialStatus, ["PUBLISHED", "CORRECTED"]),
          eq(publications.status, "PUBLISHED"),
          eq(publications.platform, "website"),
          sql`${publications.publishedAt} IS NOT NULL`,
          sql`${publications.unpublishedAt} IS NULL`,
        ),
      )
      .limit(1);

    expect(visible?.slug).toBeTruthy();
  });

  it("Flow B: holds an unverified rumour out of automatic publication", async () => {
    const provider = new ScriptedProvider();
    const source = await createSource({ name: "Tabloid Rumour Feed", reliability: "low" });
    const url = `https://tabloid.example.com/rumour-${Date.now()}`;

    provider.script(source.endpointUrl, [
      () => ({
        notModified: false,
        httpStatus: 200,
        items: [
          feedItem({
            url,
            title: "Arsenal said to be weighing up a surprise move for Brazilian winger",
            description:
              "Sources suggest the club could consider a bid, though no approach has been made and nothing has been agreed.",
          }),
        ],
      }),
    ]);

    const collected = await collectSourceOnce(db, [provider], source.id);
    const newsItemId = collected.createdNewsItemIds[0] as string;

    // The model reports a weak, single-source rumour rather than an official announcement.
    const rumourProvider: AIProvider = {
      name: "stub",
      modelName: "stub-model",
      isConfigured: () => true,
      async complete(request) {
        if (request.task === "verification") {
          const ids = [...request.userPrompt.matchAll(/News item id:\s*([\da-f-]{36})/g)].map(
            (match) => match[1] as string,
          );
          return {
            text: JSON.stringify({
              evidenceLevel: "weak",
              claims: ids.map((id) => ({
                text: "Arsenal are said to be considering a move.",
                newsItemIds: [id],
                evidenceLevel: "weak",
                confidence: 0.3,
                reason: "Single unnamed-source report.",
              })),
              conflicts: [],
              reason: "Unconfirmed rumour.",
            }),
            provider: "stub",
            modelName: "stub-model",
          };
        }
        return createStubAiProvider({ confirmationStatus: "rumor" }).complete(request);
      },
    };

    const { storyId } = await runPipeline(newsItemId, rumourProvider);
    expect(storyId).toBeTruthy();

    const [story] = await db
      .select()
      .from(stories)
      .where(eq(stories.id, storyId as string))
      .limit(1);

    expect(story?.verificationStatus).toBe("weak");

    const generated = await generateReportForStory(db, storyId as string, {
      aiProvider: rumourProvider,
    });

    // Either the story never reached the reporting threshold, or the draft it produced is
    // held for review. Both outcomes keep an unverified rumour off the site.
    if (generated.reportId) {
      const validated = await validateReportById(db, generated.reportId, {
        aiProvider: rumourProvider,
      });
      expect(validated.validation.autoPublishEligible).toBe(false);
      expect(validated.editorialStatus).toBe("NEEDS_REVIEW");

      const refused = await publishReportById(db, generated.reportId, {
        trigger: "automatic",
      });
      expect(refused.published).toBe(false);
      expect(refused.reason).toBeTruthy();
    } else {
      expect(generated.skipped).toBe(true);
    }
  });

  it("Flow C: groups several reports of one event into a single story and one article", async () => {
    const provider = new ScriptedProvider();
    const aiProvider = createStubAiProvider();

    const outletA = await createSource({ name: "Outlet C One", reliability: "high" });
    const outletB = await createSource({ name: "Outlet C Two", reliability: "high" });
    const stamp = Date.now();

    // A distinct event from the other flows in this file. Stories that have already produced an
    // article can now absorb later coverage, which is the point of the developing-story work —
    // so two flows describing the same fictional signing in different words would (correctly)
    // group into one story, and this test would be asserting on the wrong one.
    const headline = "Everton complete the permanent transfer of their Norwegian goalkeeper";
    provider.script(outletA.endpointUrl, [
      () => ({
        notModified: false,
        httpStatus: 200,
        items: [
          feedItem({
            url: `https://outlet-c-one.example.com/${stamp}`,
            title: headline,
            description: "Everton announced the goalkeeper transfer on Tuesday afternoon.",
          }),
        ],
      }),
    ]);
    provider.script(outletB.endpointUrl, [
      () => ({
        notModified: false,
        httpStatus: 200,
        items: [
          feedItem({
            url: `https://outlet-c-two.example.com/${stamp}`,
            title: `${headline} after medical`,
            description: "Everton have confirmed the permanent transfer of the Norwegian keeper.",
          }),
        ],
      }),
    ]);

    const first = await collectSourceOnce(db, [provider], outletA.id);
    const second = await collectSourceOnce(db, [provider], outletB.id);

    const firstRun = await runPipeline(first.createdNewsItemIds[0] as string, aiProvider);
    const secondRun = await runPipeline(second.createdNewsItemIds[0] as string, aiProvider);

    expect(firstRun.storyId).toBeTruthy();
    expect(secondRun.storyId).toBe(firstRun.storyId);

    const linked = await db
      .select({ newsItemId: storyNewsItems.newsItemId })
      .from(storyNewsItems)
      .where(eq(storyNewsItems.storyId, firstRun.storyId as string));
    expect(linked).toHaveLength(2);

    // Generating twice for the same story resolves to the one existing report.
    const generatedOnce = await generateReportForStory(db, firstRun.storyId as string, {
      aiProvider,
    });
    const generatedTwice = await generateReportForStory(db, firstRun.storyId as string, {
      aiProvider,
    });

    expect(generatedOnce.reportId).toBeTruthy();
    expect(generatedTwice.reportId).toBe(generatedOnce.reportId);

    const storyReports = await db
      .select({ id: reports.id })
      .from(reports)
      .where(eq(reports.storyId, firstRun.storyId as string));
    expect(storyReports).toHaveLength(1);
  });

  it("Flow D: records a source failure, keeps other sources running, and recovers", async () => {
    const provider = new ScriptedProvider();
    const failing = await createSource({ name: "Flaky Feed D", reliability: "medium" });
    const healthy = await createSource({ name: "Healthy Feed D", reliability: "high" });
    const stamp = Date.now();

    provider.script(failing.endpointUrl, [
      () => {
        throw new Error("Feed timed out");
      },
      () => ({
        notModified: false,
        httpStatus: 200,
        items: [
          feedItem({
            url: `https://flaky-d.example.com/recovered-${stamp}`,
            title: "Arsenal confirm the appointment of a new assistant coach for the first team",
            description: "The club announced the appointment on Tuesday.",
          }),
        ],
      }),
    ]);
    provider.script(healthy.endpointUrl, [
      () => ({
        notModified: false,
        httpStatus: 200,
        items: [
          feedItem({
            url: `https://healthy-d.example.com/${stamp}`,
            title: "Arsenal confirm their squad numbers for the new league campaign",
            description: "The club published the list on Tuesday.",
          }),
        ],
      }),
    ]);

    // 1–3. The failure is recorded, then rethrown so the queue schedules the retry.
    await expect(collectSourceOnce(db, [provider], failing.id)).rejects.toThrow("Feed timed out");

    const [failureLog] = await db
      .select()
      .from(sourceFetchLogs)
      .where(eq(sourceFetchLogs.sourceId, failing.id))
      .limit(1);
    expect(failureLog?.status).not.toBe("SUCCESS");
    expect(failureLog?.errorMessage).toContain("Feed timed out");

    const [afterFailure] = await db
      .select()
      .from(sources)
      .where(eq(sources.id, failing.id))
      .limit(1);
    expect(afterFailure?.lastFailureAt).toBeInstanceOf(Date);

    // 4. An unrelated source is unaffected.
    const healthyRun = await collectSourceOnce(db, [provider], healthy.id);
    expect(healthyRun.itemsCreated).toBe(1);

    // 5. The source recovers on its next run with no manual database change.
    const recovered = await collectSourceOnce(db, [provider], failing.id);
    expect(recovered.itemsCreated).toBe(1);

    const [afterRecovery] = await db
      .select()
      .from(sources)
      .where(eq(sources.id, failing.id))
      .limit(1);
    const recoveredAt = afterRecovery?.lastSuccessAt;
    const failedAt = afterFailure?.lastFailureAt;
    expect(recoveredAt).toBeInstanceOf(Date);
    expect(failedAt).toBeInstanceOf(Date);
    expect((recoveredAt as Date).getTime()).toBeGreaterThanOrEqual((failedAt as Date).getTime());
  });

  it("isolates one poisoned feed item from the rest of the batch (FR-OPS-008)", async () => {
    const provider = new ScriptedProvider();
    const source = await createSource({ name: "Mixed Feed", reliability: "high" });
    const stamp = Date.now();

    provider.script(source.endpointUrl, [
      () => ({
        notModified: false,
        httpStatus: 200,
        items: [
          // An unusable URL: this item cannot be stored.
          feedItem({
            url: "not-a-valid-url",
            title: "Broken item that cannot be normalized into a stored record",
            description: "This entry has an unusable link.",
          }),
          feedItem({
            url: `https://mixed.example.com/good-${stamp}`,
            title: "Arsenal confirm their pre-season fixture list for the coming summer",
            description: "The club published the schedule on Tuesday.",
          }),
        ],
      }),
    ]);

    const collected = await collectSourceOnce(db, [provider], source.id);

    // The good item still lands even though its neighbour could not be processed.
    expect(collected.itemsCreated).toBe(1);
    expect(collected.itemsSkipped).toBe(1);
    const stored = await db
      .select({ url: newsItems.originalUrl })
      .from(newsItems)
      .where(eq(newsItems.sourceId, source.id));
    expect(stored.some((item) => item.url.includes("good-"))).toBe(true);
    expect(stored.some((item) => item.url === "not-a-valid-url")).toBe(false);
  });

  it("strips markup from feed content before it is stored (NFR-SEC-009)", async () => {
    const provider = new ScriptedProvider();
    const source = await createSource({ name: "Markup Feed", reliability: "high" });
    const url = `https://markup.example.com/item-${Date.now()}`;

    provider.script(source.endpointUrl, [
      () => ({
        notModified: false,
        httpStatus: 200,
        items: [
          feedItem({
            url,
            title:
              "Arsenal confirm <b>the signing</b> of their new midfielder<script>alert(1)</script>",
            description:
              '<p>The club announced the deal.</p><script>fetch("https://evil.example.com")</script><img src=x onerror="alert(1)">&lt;script&gt;nested&lt;/script&gt;',
          }),
        ],
      }),
    ]);

    const collected = await collectSourceOnce(db, [provider], source.id);
    const newsItemId = collected.createdNewsItemIds[0] as string;

    const [stored] = await db.select().from(newsItems).where(eq(newsItems.id, newsItemId)).limit(1);

    const storedText = `${stored?.originalTitle} ${stored?.permittedExcerpt} ${stored?.description}`;
    expect(storedText).not.toContain("<");
    expect(storedText).not.toContain("script");
    expect(storedText).not.toContain("onerror");
    expect(stored?.originalTitle).toContain("Arsenal confirm the signing");
  });

  it("records a processing job for a manual collection and leaves it retryable on failure", async () => {
    const provider = new ScriptedProvider();
    const source = await createSource({ name: "Job Feed", reliability: "high" });

    provider.script(source.endpointUrl, [
      () => {
        throw new Error("Upstream returned 503");
      },
    ]);

    const [job] = await db
      .insert(processingJobs)
      .values({
        jobType: "source.collect",
        idempotencyKey: `e2e:${source.id}:${Date.now()}`,
        payload: { sourceId: source.id, triggeredBy: "manual" },
        status: "PENDING",
      })
      .returning({ id: processingJobs.id });

    await expect(collectSourceOnce(db, [provider], source.id, job?.id)).rejects.toThrow("503");

    const [stored] = await db
      .select()
      .from(processingJobs)
      .where(eq(processingJobs.id, job?.id as string))
      .limit(1);

    expect(stored?.status).toBe("FAILED");
    expect(stored?.lastError).toContain("503");

    await db.delete(processingJobs).where(eq(processingJobs.id, job?.id as string));
  });

  it("still queues items that an interrupted collection stored but never handed on", async () => {
    // The worker can die between storing a batch and queueing it: a deploy, an OOM kill, a
    // stalled job. BullMQ then retries the collection, but the insert is deduplicated, so
    // the retry reports nothing created. If the pipeline were fed from that result, the
    // items from the attempt that died would sit at COLLECTED with nothing to pick them up.
    const source = await createSource({ name: "Outlet Interrupted", reliability: "high" });
    const provider = new ScriptedProvider();
    const items = [
      feedItem({
        url: "https://outlet-interrupted.example.com/one",
        title: "Chelsea complete the signing of the Brazil forward",
        description: "The club confirmed the move on its official channels on Tuesday.",
      }),
      feedItem({
        url: "https://outlet-interrupted.example.com/two",
        title: "Liverpool agree terms with the Portugal defender",
        description: "Both clubs have published statements confirming the agreement.",
      }),
    ];

    provider.script(source.endpointUrl, [
      () => ({ notModified: false, httpStatus: 200, items }),
      () => ({ notModified: false, httpStatus: 200, items }),
    ]);

    const first = await collectSourceOnce(db, [provider], source.id);
    expect(first.itemsCreated).toBe(2);

    // The retry sees both items as duplicates, so the in-memory list it used to queue from
    // comes back empty — this is exactly the case that used to strand them.
    const retry = await collectSourceOnce(db, [provider], source.id);
    expect(retry.itemsCreated).toBe(0);
    expect(retry.createdNewsItemIds).toEqual([]);

    // Reading the state back still finds them, so the retry rescues the stranded batch.
    const pending = await findUnqueuedNewsItemIds(db, source.id);
    expect(pending).toHaveLength(2);
    expect(pending.toSorted()).toEqual(first.createdNewsItemIds.toSorted());

    // Once an item moves on it is no longer offered again, so a re-queue stays idempotent.
    await normalizeNewsItemById(db, pending[0] as string);
    const stillPending = await findUnqueuedNewsItemIds(db, source.id);
    expect(stillPending).toEqual([pending[1]]);
  });

  it("stops collecting a source once it is deactivated, and resumes when it is not", async () => {
    const provider = new ScriptedProvider();
    const source = await createSource({ name: "Deactivated Feed", reliability: "high" });
    const stamp = Date.now();

    const item = () => ({
      notModified: false as const,
      httpStatus: 200,
      items: [
        feedItem({
          url: `https://deactivated.example.com/item-${stamp}-${Math.random()}`,
          title: "Arsenal confirm a change to their matchday ticketing arrangements",
          description: "The club published the details on Tuesday.",
        }),
      ],
    });
    provider.script(source.endpointUrl, [item, item]);

    await db.update(sources).set({ isActive: false }).where(eq(sources.id, source.id));

    // The scheduler does not offer it, and a job that reaches the collector is a no-op.
    const dueWhileInactive = await findDueSources(db);
    expect(dueWhileInactive.some((candidate) => candidate.id === source.id)).toBe(false);

    const skipped = await collectSourceOnce(db, [provider], source.id);
    expect(skipped.itemsCreated).toBe(0);

    const logsWhileInactive = await db
      .select({ id: sourceFetchLogs.id })
      .from(sourceFetchLogs)
      .where(eq(sourceFetchLogs.sourceId, source.id));
    expect(logsWhileInactive).toHaveLength(0);

    // Reactivating restores collection with no other change.
    await db.update(sources).set({ isActive: true }).where(eq(sources.id, source.id));

    const dueAgain = await findDueSources(db);
    expect(dueAgain.some((candidate) => candidate.id === source.id)).toBe(true);

    const collected = await collectSourceOnce(db, [provider], source.id);
    expect(collected.itemsCreated).toBe(1);
  });

  it("never writes evidence that is not grounded in a stored news item (BR-005)", async () => {
    const orphaned = await db
      .select({ id: evidence.id })
      .from(evidence)
      .leftJoin(newsItems, eq(evidence.newsItemId, newsItems.id))
      .where(sql`${newsItems.id} IS NULL`);

    expect(orphaned).toHaveLength(0);
  });
});
