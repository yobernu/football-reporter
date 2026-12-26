/**
 * Hand-labelled classification cases.
 *
 * Headlines and excerpts are written for this file, not copied from any publisher, so the set
 * can live in the repository and be read by anyone. They are modelled on the shapes the real
 * feeds produce: wire headlines, club announcements, the hedged transfer copy that makes up
 * most of a January window, and the cases that are genuinely ambiguous.
 *
 * `expectedCategory` is what a careful editor would file the item under. Where more than one
 * answer is defensible, `alsoAcceptable` lists the others, so the score measures real mistakes
 * rather than disagreements about taxonomy.
 */
export interface ClassificationCase {
  id: string;
  title: string;
  excerpt: string;
  expectedCategory: string;
  alsoAcceptable?: string[];
  expectedTransferStage?: string | null;
  expectedClubs?: string[];
  /** Why this case is in the set — what it would catch if it regressed. */
  note: string;
}

export const CLASSIFICATION_CASES: readonly ClassificationCase[] = [
  {
    id: "transfer-rumour-hedged",
    title: "Arsenal said to be weighing up a surprise move for Brazilian winger",
    excerpt:
      "Reports in Spain suggest the club are among several monitoring the 22-year-old, though no approach has been made and the player's club have not commented.",
    expectedCategory: "transfers",
    expectedTransferStage: "club_interest",
    expectedClubs: ["arsenal"],
    note: "The commonest shape in the window. Must not be read as a done deal.",
  },
  {
    id: "transfer-official-announcement",
    title: "Chelsea confirm the signing of the Dutch defender on a five-year contract",
    excerpt:
      "The club announced on Tuesday that the defender has completed his move and will wear the number four shirt.",
    expectedCategory: "transfers",
    expectedTransferStage: "completed",
    expectedClubs: ["chelsea"],
    note: "An official announcement must be distinguishable from a rumour; it is the only thing that auto-publishes a transfer.",
  },
  {
    id: "transfer-negotiations",
    title: "Liverpool open talks with Portuguese club over midfielder",
    excerpt:
      "Representatives met this week to discuss a possible structure, with an opening bid expected to follow.",
    expectedCategory: "transfers",
    expectedTransferStage: "negotiations",
    expectedClubs: ["liverpool"],
    note: "The middle of the ladder: further than interest, short of agreement.",
  },
  {
    id: "transfer-medical",
    title: "Tottenham defender set to sign after completing his medical",
    excerpt:
      "The 24-year-old underwent a medical on Thursday morning with an announcement expected within days.",
    expectedCategory: "transfers",
    expectedTransferStage: "medical",
    expectedClubs: ["tottenham-hotspur"],
    note: "Nearly done is not done. Wording must stay short of confirmed.",
  },
  {
    id: "injury-report",
    title: "Manchester City forward sidelined with a hamstring injury",
    excerpt:
      "The manager confirmed the forward will miss the next three fixtures after picking up the problem in training.",
    expectedCategory: "injuries-and-suspensions",
    expectedClubs: ["manchester-city"],
    note: "Injuries read like club news but have their own publishing policy.",
  },
  {
    id: "suspension",
    title: "Manchester United midfielder suspended for three matches after red card",
    excerpt:
      "The governing body upheld the dismissal, ruling the midfielder out of the next three league games.",
    expectedCategory: "injuries-and-suspensions",
    expectedClubs: ["manchester-united"],
    note: "Suspensions belong with injuries: both are availability news.",
  },
  {
    id: "match-report",
    title: "Arsenal beat Everton at full-time to move second",
    excerpt:
      "Two second-half goals settled the match, lifting the visitors above their rivals on goal difference.",
    expectedCategory: "match-reports",
    expectedClubs: ["arsenal"],
    note: "A completed fixture, not a preview.",
  },
  {
    id: "match-preview",
    title: "Chelsea team news ahead of the weekend derby, with a predicted lineup",
    excerpt:
      "The manager has a full squad available apart from one doubt, and is expected to name an unchanged side.",
    expectedCategory: "match-previews",
    expectedClubs: ["chelsea"],
    note: "Previews and reports are easy to confuse and have different shelf lives.",
  },
  {
    id: "club-news-plain",
    title: "Liverpool announce a new academy partnership for the coming season",
    excerpt:
      "The club said the arrangement will create additional coaching places at under-16 level from August.",
    expectedCategory: "club-news",
    expectedClubs: ["liverpool"],
    note: "The default bucket. Must not be dragged into transfers by a stray word.",
  },
  {
    id: "analysis-tactical",
    title: "Tactical analysis: how Manchester City have changed their build-up",
    excerpt:
      "A closer look at the positional changes behind the shift, explained with reference to the last six matches.",
    expectedCategory: "analysis",
    expectedClubs: ["manchester-city"],
    note: "Analysis is interpretation and never auto-publishes; misfiling it would route opinion onto the front page.",
  },
  {
    id: "business-governance",
    title: "Premier League clubs vote on revised spending rules",
    excerpt:
      "A majority backed the revised framework at Thursday's meeting, with implementation set for next season.",
    expectedCategory: "football-business-and-governance",
    alsoAcceptable: ["breaking-news"],
    note: "Governance copy often contains no club name at all.",
  },
  {
    id: "international",
    title: "Spain name their squad for the upcoming international fixtures",
    excerpt:
      "The selection includes two uncapped players ahead of next month's qualifying matches.",
    expectedCategory: "international-football",
    alsoAcceptable: ["club-news"],
    note: "International windows produce copy that mentions clubs only incidentally.",
  },
  {
    id: "transfer-word-in-non-transfer",
    title: "Arsenal confirm their squad numbers for the new league campaign",
    excerpt:
      "The club published the full list on Friday, with several academy graduates receiving first-team numbers.",
    expectedCategory: "club-news",
    expectedClubs: ["arsenal"],
    note: "A trap: squad-number copy is not a transfer, though it sits near transfer vocabulary.",
  },
  {
    id: "manager-departure",
    title: "Everton part company with their manager after a run of defeats",
    excerpt:
      "The club thanked him for his service and said an assistant will take charge for the next fixture.",
    expectedCategory: "club-news",
    alsoAcceptable: ["breaking-news"],
    note: "A managerial change is major club news but not a transfer.",
  },
  {
    id: "contract-renewal",
    title: "Manchester United forward signs a contract extension to 2029",
    excerpt: "The forward has agreed fresh terms, ending speculation about his future at the club.",
    expectedCategory: "transfers",
    alsoAcceptable: ["club-news", "player-news"],
    expectedClubs: ["manchester-united"],
    note: "A renewal is contract news without a move; either filing is defensible.",
  },
  {
    id: "loan-recall",
    title: "Tottenham recall their young striker from a loan spell early",
    excerpt:
      "The striker returns to the parent club after making twelve appearances in the first half of the season.",
    expectedCategory: "transfers",
    expectedTransferStage: null,
    expectedClubs: ["tottenham-hotspur"],
    note: "Loan movement is transfer activity even without a fee.",
  },
];
