import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import PrivacyPage from "./page";

function textFor(storeVersion: string | undefined, diagnosis = ""): string {
  vi.stubEnv("EXTENSION_STORE_VERSION", storeVersion);
  vi.stubEnv("DIAGNOSIS_ENABLED", diagnosis);
  return renderToStaticMarkup(<PrivacyPage />)
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");
}
// The extension in the store tracks problems (0.3.0): the full copy.
const text = textFor("0.3.0");
const before = textFor("0.2.3");
const withNeetCode = textFor("0.3.1");
const withRules = textFor("0.4.0");
const diagnosisOpen = textFor("0.4.0", "true");
afterEach(() => vi.unstubAllEnvs());

describe("privacy page and the problem slug (SEC-13, PRB-15)", () => {
  it("SEC-13 PRB-15 says the problem name from LeetCode addresses is stored, with an example", () => {
    expect(text).toContain("Track LeetCode problems");
    expect(text).toContain("two-sum");
    expect(text).toContain("The rest of the address is never stored or sent");
  });

  it("SEC-13 says the feature is off by default", () => {
    expect(text).toContain("is off until you turn it on");
  });

  it("SEC-13 the deletion sentence reads well while the feature is live", () => {
    expect(text).toContain(
      "Delete account removes your account and all study data, including problem names",
    );
  });

  it("SEC-13 says turning it off stops new names and can delete the history, keeping study time", () => {
    expect(text).toContain("Turning it off stops new problem names");
    expect(text).toContain("delete your whole problem history");
    expect(text).toContain("Your study time stays either way");
    expect(text).toContain("problem names stay until you delete your account");
  });

  it("SEC-13 lists the localStorage flag of the announcement card as a browser-only preference", () => {
    expect(text).toContain("localStorage");
    expect(text).toContain("announcement");
    expect(text).toContain("stays in that browser");
  });

  it("SEC-13 PRB-15 no longer claims that no part of an address is ever recorded", () => {
    expect(text).not.toContain("The extension never records full addresses");
    expect(text).toContain("Apart from the LeetCode problem name");
  });

  it("PRB-22 SEC-13 store 0.3.0: LeetCode-only text, nothing about NeetCode", () => {
    expect(text).not.toContain("NeetCode");
    expect(text).not.toContain("neetcode");
    expect(text).not.toContain("coding problems");
  });

  it("PRB-22 SEC-13 PRB-15 store 0.3.1: the approved table row, section title and paragraph", () => {
    expect(withNeetCode).toContain(
      "Only if you turn on Track coding problems: the problem name in a LeetCode or NeetCode address (for example two-sum), saved with the study period",
    );
    expect(withNeetCode).toContain("Showing your time per problem");
    expect(withNeetCode).toContain("Coding problems (LeetCode and NeetCode)");
    expect(withNeetCode).toContain(
      "Track coding problems is off until you turn it on in Settings. When it is on, the extension reads the problem name from the address of a leetcode.com or neetcode.io tab (for example two-sum in leetcode.com/problems/two-sum/) and saves only that name with your study time. Only these two sites count: lookalike addresses, such as neetcode.io.example.com, never do. The rest of the address is never stored or sent.",
    );
    expect(withNeetCode).toContain("Apart from the problem name described below,");
    expect(withNeetCode).not.toContain("Apart from the LeetCode problem name");
  });

  it("PRB-22 SEC-13 store 0.3.1: the old label is gone, the rest of the copy stays", () => {
    expect(withNeetCode).not.toContain("Track LeetCode problems");
    expect(withNeetCode).toContain(
      "Turning off Track coding problems lets you delete only the problem names",
    );
    expect(withNeetCode).toContain("Turning it off stops new problem names");
    expect(withNeetCode).toContain("announcement about coding problems");
  });

  it("PRB-23 SEC-13 while the store has 0.2.3, missing or invalid version, the problem copy is gone", () => {
    for (const hidden of [before, textFor(undefined), textFor("nope")]) {
      expect(hidden).not.toContain("Track LeetCode problems");
      expect(hidden).not.toContain("LeetCode problems");
      expect(hidden).not.toContain("two-sum");
      expect(hidden).not.toContain("localStorage");
      expect(hidden).not.toContain("problem name");
      expect(hidden).toContain("Nothing else. The extension never records full addresses");
      expect(hidden).toContain(
        "Delete account removes your account and all study data immediately",
      );
    }
  });
});

describe("privacy page and problem sites (SEC-13, PSR-18)", () => {
  it("SEC-13 PSR-18 store 0.4.0: the sites you add, the example address is not stored, the advice", () => {
    expect(withRules).toContain("Problem sites you add");
    expect(withRules).toContain("The address you paste is not stored, not sent and not logged");
    expect(withRules).toContain("the problem id (one part of the address)");
    expect(withRules).toContain(
      "Only add pages where the address names a problem. Do not add pages whose address names a person, an account or a private link (for example a profile page or a shared document): CareerOS would store that part of the address as the problem id. You can remove a problem site and its history at any time.",
    );
    expect(withRules).toContain("Apart from the problem name or id described below,");
  });

  it("SEC-13 ENV-05c before 0.4.0 or with the version unset the text is as it was", () => {
    for (const earlier of [withNeetCode, text, before, textFor(undefined)]) {
      expect(earlier).not.toContain("Problem sites you add");
      expect(earlier).not.toContain("problem sites you add");
      expect(earlier).not.toContain("problem name or id");
    }
  });
});

describe("privacy page and the diagnosis (SEC-13 amended #318, #326)", () => {
  // The text must be live before the screens (DGN-12, DGN-44, DGN-56), so no switch hides it.
  const everyState = [before, text, withNeetCode, withRules, diagnosisOpen, textFor(undefined)];

  it("SEC-13 DGN-56 is shown for every extension version, with the screens hidden or open", () => {
    for (const page of everyState) {
      expect(page).toContain("Diagnosis and your LeetCode profile");
      expect(page).toContain("Weekly summary written by AI");
      expect(page).toContain("Last updated December 29, 2026");
    }
  });

  it("SEC-13 DGN-56 says the page is not open yet only while it is hidden", () => {
    const notYet =
      "The Diagnosis page is not open yet. Until it is, you cannot save a LeetCode username, and CareerOS sends nothing to LeetCode or Anthropic.";
    const seeData = "The Diagnosis page and Settings show your LeetCode username";
    expect(withRules).toContain(notYet);
    expect(withRules).not.toContain(seeData);
    expect(diagnosisOpen).not.toContain("not open yet");
    expect(diagnosisOpen).toContain(seeData);
  });

  it("SEC-13 DGN-04 DGN-07 the username goes to leetcode.com only on a user action", () => {
    expect(withRules).toContain(
      "When you save a username or press Import again, our server sends that username to leetcode.com and reads the public profile. This never happens on a schedule.",
    );
    expect(withRules).toContain("CareerOS never asks for your LeetCode password");
  });

  it("SEC-13 DGN-10 says what is kept from the profile and what is not", () => {
    expect(withRules).toContain(
      "From the profile, CareerOS keeps only the counts, one date per topic and the time of the import",
    );
    expect(withRules).toContain("the last 20 accepted problems, but it does not keep that list");
    expect(withRules).toContain(
      "It does not read your code, your languages, or the name and picture on the profile",
    );
  });

  it("SEC-13 DGN-02 anyone can save any public username, with the contact", () => {
    expect(withRules).toContain("anyone can save any public username");
    expect(withRules).toContain("If you think someone saved yours, write to");
  });

  it("SEC-13 DGN-03 DGN-05 removing the username, and the import time that stays", () => {
    expect(withRules).toContain(
      "Remove username in Settings deletes the username, the imported numbers and the weekly summary",
    );
    expect(withRules).toContain(
      "The times of your last import, of recent import tries and of the last summary try stay, so the limits keep working",
    );
  });

  it("SEC-13 DATA-20 DATA-22 DATA-23 DATA-24 every stored kind of data has a row", () => {
    for (const row of [
      "Only if you save one: a public LeetCode username",
      "From that public profile: how many problems are solved, per difficulty and per topic; for each topic, the date of the latest one among the last 20 accepted; and the time of the import",
      "The times of your import tries and of your last import",
      "Only if you choose Continue for the weekly AI summary: that choice, its time and the AI provider it was for, the latest summary with its time and AI model, and the time of the last try",
      "For each AI call: the task, the AI model, the amount of text (in tokens), how long it took, the result and the time.",
    ]) {
      expect(withRules).toContain(row);
    }
  });

  it("SEC-13 PRB-01 lists the problem tracking setting by its released name", () => {
    expect(withRules).toContain("Your Track coding problems setting: on or off, and when it");
    expect(text).toContain("Your Track LeetCode problems setting: on or off, and when it");
    expect(before).not.toContain("setting: on or off");
  });

  it("SEC-13 names LeetCode as a receiver, and the basis of the import and the summary", () => {
    expect(withRules).toContain("LeetCode receives the username you save, when an import runs");
    expect(withRules).toContain(
      "The import runs only when you ask for it, and the summary only after you choose Continue.",
    );
    expect(withRules).toContain(
      "Sending your LeetCode username to LeetCode and your numbers to Anthropic are international transfers",
    );
  });

  it("SEC-13 DGN-49 lists the diagnosis goal", () => {
    expect(withRules).toContain(
      "Your diagnosis goal: a number from 10 to 100 (30 until you change it)",
    );
  });

  it("SEC-13 DGN-30..32 the summary is off until Continue; what is sent and what is not", () => {
    expect(withRules).toContain("The weekly summary is off until you choose Continue");
    expect(withRules).toContain("You get at most one every 7 days");
    expect(withRules).toContain("If a try fails, a later visit can send the numbers again");
    expect(withRules).toContain(
      "What is sent: the topic names, how many problems you solved per topic and per difficulty, each topic's status, and how long ago you practiced it.",
    );
    expect(withRules).toContain(
      "What is not sent: your email, your name, your LeetCode username, the list of problems and your study time.",
    );
  });

  it("SEC-13 DGN-34 the summary can be wrong, as its label says", () => {
    expect(withRules).toContain("The summary is written by AI and can be wrong");
  });

  it("SEC-13 DGN-44 names Anthropic: retention, no training, places, transfer, its companies", () => {
    expect(withRules).toContain("Anthropic may not train its models on this data");
    expect(withRules).toContain("within 30 days");
    expect(withRules).toContain("stores the data in the United States");
    expect(withRules).toContain("LGPD, article 33, item IX");
    expect(renderToStaticMarkup(<PrivacyPage />)).toContain(
      'href="https://www.anthropic.com/subprocessors"',
    );
    expect(withRules).not.toContain("to OpenAI");
  });

  it("SEC-13 DGN-44 DGN-57 with an OpenAI model the page names OpenAI, with its own facts", () => {
    vi.stubEnv("AI_MODEL", "gpt-6-luna");
    const html = renderToStaticMarkup(<PrivacyPage />);
    vi.stubEnv("AI_MODEL", undefined);
    for (const fact of [
      "sends your diagnosis numbers to OpenAI, our AI provider",
      "sends nothing to LeetCode or OpenAI",
      "CareerOS can use Anthropic or OpenAI as its AI provider, and now uses OpenAI.",
      "OpenAI does not train its models on this data unless CareerOS chooses to share it. CareerOS does not share it.",
      "for up to 30 days, to check for abuse",
      "It may process and store the data in the United States, Ireland, the United Kingdom, Japan and other countries",
      "your numbers to OpenAI are international transfers",
      'href="https://openai.com/policies/sub-processor-list/"',
    ])
      expect(html).toContain(fact);
    expect(html).not.toContain("to Anthropic");
    expect(html).not.toContain("anthropic.com");
  });

  it("SEC-13 DGN-57 names every provider CareerOS can use, the one in use, and what a change means", () => {
    expect(withRules).toContain(
      "CareerOS can use Anthropic or OpenAI as its AI provider, and now uses Anthropic. It sends nothing to a provider until you choose Continue for that provider. After a change, the earlier one keeps what it already received until it deletes it under its own terms.",
    );
  });

  it("SEC-13 DGN-36 DGN-42 the switch off, and the AI call records that hold no text", () => {
    expect(withRules).toContain("You can turn off Weekly summary in Settings at any time");
    expect(withRules).toContain(
      "Two records stay until you delete your account: the times of the last try, including when you chose Continue, and the records of past AI calls. Neither holds any text.",
    );
    expect(withRules).toContain("Never the text");
  });

  it("SEC-13 DATA-12 deleting the account deletes everything from the diagnosis", () => {
    for (const page of everyState) {
      expect(page).toContain(
        "Delete account also deletes everything from the diagnosis: the LeetCode username, the imported numbers, the goal, the weekly summary, and the records of imports and AI calls.",
      );
    }
  });

  it("SEC-13 DGN-23 PRB-23 the use of tracked problems shows only while tracking is released", () => {
    const tracked = "The diagnosis also uses the problem names saved with your study time";
    expect(withRules).toContain(tracked);
    expect(withRules).toContain(
      "If you turned problem tracking off and kept the history, it still uses that history until you delete it",
    );
    expect(before).not.toContain(tracked);
  });
});
