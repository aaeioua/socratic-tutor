/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as addOffered from "../addOffered.js";
import type * as backups from "../backups.js";
import type * as bookContents from "../bookContents.js";
import type * as bookList from "../bookList.js";
import type * as bookMaths from "../bookMaths.js";
import type * as bridges from "../bridges.js";
import type * as carryOn from "../carryOn.js";
import type * as chapterConcepts from "../chapterConcepts.js";
import type * as chapters from "../chapters.js";
import type * as checks from "../checks.js";
import type * as citations from "../citations.js";
import type * as clearText from "../clearText.js";
import type * as comesNext from "../comesNext.js";
import type * as conceptEdits from "../conceptEdits.js";
import type * as conceptPrompt from "../conceptPrompt.js";
import type * as concepts from "../concepts.js";
import type * as continuing from "../continuing.js";
import type * as conversions from "../conversions.js";
import type * as convert from "../convert.js";
import type * as copyBlocks from "../copyBlocks.js";
import type * as copyMarkdown from "../copyMarkdown.js";
import type * as deletion from "../deletion.js";
import type * as dollarSigns from "../dollarSigns.js";
import type * as dom from "../dom.js";
import type * as draftMap from "../draftMap.js";
import type * as draftedMap from "../draftedMap.js";
import type * as edits from "../edits.js";
import type * as epubFile from "../epubFile.js";
import type * as epubPages from "../epubPages.js";
import type * as estimates from "../estimates.js";
import type * as exports from "../exports.js";
import type * as extraUsage from "../extraUsage.js";
import type * as figures from "../figures.js";
import type * as findAgain from "../findAgain.js";
import type * as findChapters from "../findChapters.js";
import type * as findConcepts from "../findConcepts.js";
import type * as firstRun from "../firstRun.js";
import type * as fit from "../fit.js";
import type * as fitting from "../fitting.js";
import type * as flags from "../flags.js";
import type * as foundConcepts from "../foundConcepts.js";
import type * as freeModels from "../freeModels.js";
import type * as freeTraining from "../freeTraining.js";
import type * as goalPrompt from "../goalPrompt.js";
import type * as goals from "../goals.js";
import type * as headings from "../headings.js";
import type * as highlight from "../highlight.js";
import type * as history from "../history.js";
import type * as instructions from "../instructions.js";
import type * as jobs from "../jobs.js";
import type * as kinds from "../kinds.js";
import type * as knownAnswers from "../knownAnswers.js";
import type * as languageFiles from "../languageFiles.js";
import type * as languages from "../languages.js";
import type * as learnerModel from "../learnerModel.js";
import type * as limits from "../limits.js";
import type * as lookups from "../lookups.js";
import type * as loops from "../loops.js";
import type * as markers from "../markers.js";
import type * as marks from "../marks.js";
import type * as mastery from "../mastery.js";
import type * as measures from "../measures.js";
import type * as mergeStep from "../mergeStep.js";
import type * as merges from "../merges.js";
import type * as messages from "../messages.js";
import type * as missing from "../missing.js";
import type * as model from "../model.js";
import type * as modelSettings from "../modelSettings.js";
import type * as modelTests from "../modelTests.js";
import type * as offerPrompt from "../offerPrompt.js";
import type * as offeredConcept from "../offeredConcept.js";
import type * as offers from "../offers.js";
import type * as ollama from "../ollama.js";
import type * as ollamaAddress from "../ollamaAddress.js";
import type * as ollamaModel from "../ollamaModel.js";
import type * as openRouter from "../openRouter.js";
import type * as openRouterKey from "../openRouterKey.js";
import type * as openRouterModel from "../openRouterModel.js";
import type * as openRouterProblems from "../openRouterProblems.js";
import type * as outcomes from "../outcomes.js";
import type * as owner from "../owner.js";
import type * as pageReading from "../pageReading.js";
import type * as pages from "../pages.js";
import type * as passages from "../passages.js";
import type * as pdf from "../pdf.js";
import type * as photoReading from "../photoReading.js";
import type * as photos from "../photos.js";
import type * as pieces from "../pieces.js";
import type * as placeNames from "../placeNames.js";
import type * as policy from "../policy.js";
import type * as printedNumbers from "../printedNumbers.js";
import type * as projects from "../projects.js";
import type * as quote from "../quote.js";
import type * as quotePlaces from "../quotePlaces.js";
import type * as readPages from "../readPages.js";
import type * as readText from "../readText.js";
import type * as reply from "../reply.js";
import type * as replyFormat from "../replyFormat.js";
import type * as restart from "../restart.js";
import type * as reviewDates from "../reviewDates.js";
import type * as reviewPlace from "../reviewPlace.js";
import type * as reviews from "../reviews.js";
import type * as sample from "../sample.js";
import type * as savedCopy from "../savedCopy.js";
import type * as scans from "../scans.js";
import type * as settings from "../settings.js";
import type * as shortName from "../shortName.js";
import type * as sleep from "../sleep.js";
import type * as sourceRemoval from "../sourceRemoval.js";
import type * as sourceText from "../sourceText.js";
import type * as sources from "../sources.js";
import type * as spending from "../spending.js";
import type * as spendingLimit from "../spendingLimit.js";
import type * as splitStep from "../splitStep.js";
import type * as tableCheck from "../tableCheck.js";
import type * as taughtFrom from "../taughtFrom.js";
import type * as teachingSettings from "../teachingSettings.js";
import type * as testRequest from "../testRequest.js";
import type * as textBook from "../textBook.js";
import type * as textFile from "../textFile.js";
import type * as textPieces from "../textPieces.js";
import type * as threads from "../threads.js";
import type * as turn from "../turn.js";
import type * as tutorPrompt from "../tutorPrompt.js";
import type * as unmatchStep from "../unmatchStep.js";
import type * as unreadable from "../unreadable.js";
import type * as webArticle from "../webArticle.js";
import type * as webFetch from "../webFetch.js";
import type * as webMaths from "../webMaths.js";
import type * as webPages from "../webPages.js";
import type * as wholeBook from "../wholeBook.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  addOffered: typeof addOffered;
  backups: typeof backups;
  bookContents: typeof bookContents;
  bookList: typeof bookList;
  bookMaths: typeof bookMaths;
  bridges: typeof bridges;
  carryOn: typeof carryOn;
  chapterConcepts: typeof chapterConcepts;
  chapters: typeof chapters;
  checks: typeof checks;
  citations: typeof citations;
  clearText: typeof clearText;
  comesNext: typeof comesNext;
  conceptEdits: typeof conceptEdits;
  conceptPrompt: typeof conceptPrompt;
  concepts: typeof concepts;
  continuing: typeof continuing;
  conversions: typeof conversions;
  convert: typeof convert;
  copyBlocks: typeof copyBlocks;
  copyMarkdown: typeof copyMarkdown;
  deletion: typeof deletion;
  dollarSigns: typeof dollarSigns;
  dom: typeof dom;
  draftMap: typeof draftMap;
  draftedMap: typeof draftedMap;
  edits: typeof edits;
  epubFile: typeof epubFile;
  epubPages: typeof epubPages;
  estimates: typeof estimates;
  exports: typeof exports;
  extraUsage: typeof extraUsage;
  figures: typeof figures;
  findAgain: typeof findAgain;
  findChapters: typeof findChapters;
  findConcepts: typeof findConcepts;
  firstRun: typeof firstRun;
  fit: typeof fit;
  fitting: typeof fitting;
  flags: typeof flags;
  foundConcepts: typeof foundConcepts;
  freeModels: typeof freeModels;
  freeTraining: typeof freeTraining;
  goalPrompt: typeof goalPrompt;
  goals: typeof goals;
  headings: typeof headings;
  highlight: typeof highlight;
  history: typeof history;
  instructions: typeof instructions;
  jobs: typeof jobs;
  kinds: typeof kinds;
  knownAnswers: typeof knownAnswers;
  languageFiles: typeof languageFiles;
  languages: typeof languages;
  learnerModel: typeof learnerModel;
  limits: typeof limits;
  lookups: typeof lookups;
  loops: typeof loops;
  markers: typeof markers;
  marks: typeof marks;
  mastery: typeof mastery;
  measures: typeof measures;
  mergeStep: typeof mergeStep;
  merges: typeof merges;
  messages: typeof messages;
  missing: typeof missing;
  model: typeof model;
  modelSettings: typeof modelSettings;
  modelTests: typeof modelTests;
  offerPrompt: typeof offerPrompt;
  offeredConcept: typeof offeredConcept;
  offers: typeof offers;
  ollama: typeof ollama;
  ollamaAddress: typeof ollamaAddress;
  ollamaModel: typeof ollamaModel;
  openRouter: typeof openRouter;
  openRouterKey: typeof openRouterKey;
  openRouterModel: typeof openRouterModel;
  openRouterProblems: typeof openRouterProblems;
  outcomes: typeof outcomes;
  owner: typeof owner;
  pageReading: typeof pageReading;
  pages: typeof pages;
  passages: typeof passages;
  pdf: typeof pdf;
  photoReading: typeof photoReading;
  photos: typeof photos;
  pieces: typeof pieces;
  placeNames: typeof placeNames;
  policy: typeof policy;
  printedNumbers: typeof printedNumbers;
  projects: typeof projects;
  quote: typeof quote;
  quotePlaces: typeof quotePlaces;
  readPages: typeof readPages;
  readText: typeof readText;
  reply: typeof reply;
  replyFormat: typeof replyFormat;
  restart: typeof restart;
  reviewDates: typeof reviewDates;
  reviewPlace: typeof reviewPlace;
  reviews: typeof reviews;
  sample: typeof sample;
  savedCopy: typeof savedCopy;
  scans: typeof scans;
  settings: typeof settings;
  shortName: typeof shortName;
  sleep: typeof sleep;
  sourceRemoval: typeof sourceRemoval;
  sourceText: typeof sourceText;
  sources: typeof sources;
  spending: typeof spending;
  spendingLimit: typeof spendingLimit;
  splitStep: typeof splitStep;
  tableCheck: typeof tableCheck;
  taughtFrom: typeof taughtFrom;
  teachingSettings: typeof teachingSettings;
  testRequest: typeof testRequest;
  textBook: typeof textBook;
  textFile: typeof textFile;
  textPieces: typeof textPieces;
  threads: typeof threads;
  turn: typeof turn;
  tutorPrompt: typeof tutorPrompt;
  unmatchStep: typeof unmatchStep;
  unreadable: typeof unreadable;
  webArticle: typeof webArticle;
  webFetch: typeof webFetch;
  webMaths: typeof webMaths;
  webPages: typeof webPages;
  wholeBook: typeof wholeBook;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
