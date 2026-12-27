/**
 * The topics of the diagnosis (specs/v2/01-diagnosis.md DGN-22), chosen by CareerOS. `slug` is
 * LeetCode's tag slug, so it matches the imported counts and the catalog; `name` is our own display
 * name. This file has no imports so that a Node script (scripts/catalog/) can load it directly.
 */
export type TopicGroup = "core" | "important" | "smaller";

export interface DiagnosisTopicDefinition {
  slug: string;
  name: string;
  group: TopicGroup;
}

export const DIAGNOSIS_TOPICS: readonly DiagnosisTopicDefinition[] = [
  { slug: "array", name: "Array", group: "core" },
  { slug: "string", name: "String", group: "core" },
  { slug: "hash-table", name: "Hash Table", group: "core" },
  { slug: "dynamic-programming", name: "Dynamic Programming", group: "core" },
  { slug: "two-pointers", name: "Two Pointers", group: "important" },
  { slug: "sliding-window", name: "Sliding Window", group: "important" },
  { slug: "binary-search", name: "Binary Search", group: "important" },
  { slug: "linked-list", name: "Linked List", group: "important" },
  { slug: "stack", name: "Stack", group: "important" },
  { slug: "tree", name: "Tree", group: "important" },
  { slug: "depth-first-search", name: "Depth-First Search", group: "important" },
  { slug: "breadth-first-search", name: "Breadth-First Search", group: "important" },
  { slug: "graph", name: "Graph", group: "important" },
  { slug: "heap-priority-queue", name: "Heap", group: "important" },
  { slug: "backtracking", name: "Backtracking", group: "important" },
  { slug: "greedy", name: "Greedy", group: "important" },
  { slug: "trie", name: "Trie", group: "smaller" },
  { slug: "union-find", name: "Union Find", group: "smaller" },
  { slug: "topological-sort", name: "Topological Sort", group: "smaller" },
  { slug: "prefix-sum", name: "Prefix Sum", group: "smaller" },
  { slug: "bit-manipulation", name: "Bit Manipulation", group: "smaller" },
];
