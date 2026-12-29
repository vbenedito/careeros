/**
 * The privacy page's texts about the diagnosis (SEC-13, amended #318; DGN-01..12, 29..36, 42, 44,
 * 49). Pure. The page shows them whatever `DIAGNOSIS_ENABLED` is, because they must be live before
 * the screens are (DGN-56). The product owner approves what they claim (#326); the facts about
 * Anthropic come from ADR-0016 (V1..V4).
 */
export const ANTHROPIC_SUBPROCESSORS_URL = "https://www.anthropic.com/subprocessors";

export const DIAGNOSIS_PRIVACY = {
  /** Rows of "What we collect and why". */
  rows: [
    {
      data: "Only if you save one: a public LeetCode username",
      why: "Reading that public profile when you ask for it",
    },
    {
      data: "From that public profile: how many problems are solved, per difficulty and per topic; for each topic, the date of the latest one among the last 20 accepted; and the time of the import",
      why: "Your diagnosis: which topics are strong and which need work",
    },
    {
      data: "The times of your import tries and of your last import",
      why: "Limiting how often CareerOS reads LeetCode",
    },
    {
      data: "Your diagnosis goal: a number from 10 to 100 (30 until you change it)",
      why: "Setting the target of each topic",
    },
    {
      data: "Only if you choose Continue for the weekly AI summary: that choice and its time, the latest summary with its time and AI model, and the time of the last try",
      why: "Writing at most one summary a week, and showing it to you",
    },
    {
      data: "For each AI call: the task, the AI model, the amount of text (in tokens), how long it took, the result and the time. Never the text",
      why: "Keeping the cost of AI under a monthly limit",
    },
  ],

  /** Shown only while the screens are hidden (DGN-56): their routes answer 404. */
  notYet:
    "The Diagnosis page is not open yet. Until it is, you cannot save a LeetCode username, and CareerOS sends nothing to LeetCode or Anthropic.",

  importTitle: "Diagnosis and your LeetCode profile",
  importParagraphs: [
    "The Diagnosis page shows which topics are strong and which need work. Saving a LeetCode username in Settings is optional. CareerOS never asks for your LeetCode password.",
    "When you save a username or press Import again, our server sends that username to leetcode.com and reads the public profile. This never happens on a schedule. LeetCode gets the username and nothing about your CareerOS account.",
    "From the profile, CareerOS keeps only the counts, one date per topic and the time of the import. To find those dates it reads the last 20 accepted problems, but it does not keep that list. It does not read your code, your languages, or the name and picture on the profile.",
  ],
  /** Only while the extension in the store tracks problems (PRB-23). */
  trackedProblems:
    "The diagnosis also uses the problem names saved with your study time: their topics, and the last day you studied each one. If you turned problem tracking off and kept the history, it still uses that history until you delete it.",
  /** Followed by the contact address. */
  notVerified:
    "CareerOS does not check that a username is yours, so anyone can save any public username. If you think someone saved yours, write to",
  removal:
    "Remove username in Settings deletes the username, the imported numbers and the weekly summary. Saving another username deletes the old numbers and summary too. The times of your last import, of recent import tries and of the last summary try stay, so the limits keep working. They are deleted with your account at the latest.",

  summaryTitle: "Weekly summary written by AI",
  /** "What is sent" lists the fields of `weeklySummaryInput`; its test (DGN-31, DGN-32) pins them. */
  summaryParagraphs: [
    "The weekly summary is off until you choose Continue on the Diagnosis page. After that, when you open that page and a new summary is due, CareerOS sends your diagnosis numbers to Anthropic, our AI provider, which writes a short paragraph. You get at most one every 7 days. If a try fails, a later visit can send the numbers again.",
    "What is sent: the topic names, how many problems you solved per topic and per difficulty, each topic's status, and how long ago you practiced it. What is not sent: your email, your name, your LeetCode username, the list of problems and your study time.",
    "The summary is written by AI and can be wrong. Check it against the numbers on the page.",
    "Under its commercial terms, Anthropic may not train its models on this data. It deletes the numbers it receives and the text it writes within 30 days. It can keep them longer when the law requires it or when its safety checks flag the content: up to 2 years for the content and up to 7 years for the scores of those checks.",
    "You can turn off Weekly summary in Settings at any time. That deletes the current summary, and CareerOS sends nothing more. Anthropic deletes what it already received as described above. Two records stay until you delete your account: the times of the last try, including when you chose Continue, and the records of past AI calls. Neither holds any text.",
  ],

  legalBasis:
    "The LeetCode import and the weekly summary are part of that service. The import runs only when you ask for it, and the summary only after you choose Continue.",

  leetcode:
    "receives the username you save, when an import runs. It handles it under its own privacy policy.",
  anthropic:
    "writes the weekly summary, only if you turned it on. It stores the data in the United States and may process it in the United States, Europe, Asia and Australia. For safety reviews, support and incidents, it may also process it in other countries where it or its affiliates operate.",
  /** The text of the link to ANTHROPIC_SUBPROCESSORS_URL. */
  subprocessors: "The companies that process data for Anthropic",
  transfer:
    "Sending your LeetCode username to LeetCode and your numbers to Anthropic are international transfers. They are needed to give you the import and the summary you asked for (LGPD, article 33, item IX). Anthropic's data processing addendum applies to the data it receives.",

  /** Only when the screens are open (DGN-56). */
  seeData:
    "The Diagnosis page and Settings show your LeetCode username, imported numbers, goal and weekly summary.",
  deleteAccount:
    "Delete account also deletes everything from the diagnosis: the LeetCode username, the imported numbers, the goal, the weekly summary, and the records of imports and AI calls.",
} as const;
