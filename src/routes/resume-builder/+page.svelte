<script lang="ts">
  import { afterUpdate, onDestroy, onMount } from 'svelte';
  import ResumePdfViewer from '#lib/components/ResumePdfViewer.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import { ICON_OPTIONS } from '#lib/ui/icons.js';
  import type { PageData } from './$types.js';

  export let data: PageData;

  type ResumeDraft = {
    fullName: string;
    email: string;
    phone: string;
    location: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    targetTitle: string;
    targetEmployer: string;
    linkedinUrl: string;
    portfolioUrl: string;
    githubUrl: string;
    otherLinks: string;
    summary: string;
    skills: string;
    experience: string;
    education: string;
    certifications: string;
    projects: string;
    volunteerExperience: string;
    awards: string;
    languages: string;
  };

  type ResumeSection = {
    id: string;
    title: string;
    visible: boolean;
    content: string;
  };

  type ResumeDesign = {
    accentColor: string;
    titleColor: string;
    bodyColor: string;
    bodySize: number;
    titleSize: number;
    subtitleSize: number;
    headingSize: number;
    margin: number;
    spacing: 'compact' | 'normal' | 'relaxed';
    lineSpacing: number;
    paragraphSpacing: number;
    pageSize: 'letter' | 'a4';
    headerStyle: 'plain' | 'rule' | 'banner';
    headingCase: 'uppercase' | 'title';
    titleAlignment: 'left' | 'center';
    headingAlignment: 'left' | 'center' | 'right';
    dateAlignment: 'left' | 'center' | 'right';
    bulletStyle: 'disc' | 'square' | 'dash' | 'arrow' | 'numbered';
    bulletIndent: number;
    sectionSpacing: number;
    headingRule: boolean;
    showPageNumbers: boolean;
    sectionIcons?: Record<string, string>;
    contactIcons?: Partial<Record<'location' | 'email' | 'phone', string | undefined>>;
    pageBackgroundColor: string;
    pagePattern: 'none' | 'dots' | 'grid' | 'diagonal' | 'crosshatch' | 'waves';
    patternColor: string;
    pageFrame: 'none' | 'thin' | 'double' | 'corners';
    frameColor: string;
    frameWidth: number;
    structure: 'single' | 'left-rail' | 'right-rail' | 'top-band';
    sectionStyle: 'plain' | 'underline' | 'filled' | 'outlined' | 'left-accent' | 'numbered';
    sectionBackgroundColor: string;
  };

  type SavedResumeDesign = {
    id: string;
    studioKind: 'resume' | 'cv';
    name: string;
    description: string;
    template: Template;
    design: Partial<ResumeDesign>;
    version: number;
    createdAt: string;
    updatedAt: string;
  };

  type ExportFormat = 'pdf' | 'docx' | 'txt';
  type Template = 'ats' | 'modern' | 'compact' | 'executive' | 'sidebar' | 'minimal' | 'serif' | 'bold' | 'timeline' | 'custom' | 'academic' | 'research' | 'faculty' | 'international' | 'scholar' | 'comprehensive' | 'cv-custom';
  type EditorTab = 'personal' | 'content' | 'ai' | 'design';
  type PdfEditTarget =
    | { kind: 'section-content'; sectionId: string; label: string; start: number; end: number; original: string; context?: string }
    | { kind: 'section-title'; sectionId: string; label: string; start: number; end: number; original: string; context?: string }
    | { kind: 'draft-field'; field: keyof ResumeDraft; label: string; start: number; end: number; original: string; context?: string };

  const studioMode: 'resume' | 'cv' = data.studioMode ?? 'resume';
  const isCvStudio = studioMode === 'cv';
  const documentKindLabel = isCvStudio ? 'CV' : 'Resume';

  const resumeTemplateChoices: Array<{ id: Template; name: string; description: string }> = [
    { id: 'ats', name: 'ATS Classic', description: 'Clean single-column layout optimized for applicant tracking.' },
    { id: 'modern', name: 'Modern Teal', description: 'Contemporary spacing with a restrained teal accent rail.' },
    { id: 'compact', name: 'Compact Resume', description: 'Space-efficient typography for concise work histories.' },
    { id: 'executive', name: 'Executive', description: 'Formal navy banner and centered header.' },
    { id: 'sidebar', name: 'Sidebar', description: 'Indigo page rail with an inset content column.' },
    { id: 'minimal', name: 'Minimal', description: 'Monochrome, spacious layout with understated headings.' },
    { id: 'serif', name: 'Classic Serif', description: 'Traditional centered presentation with formal rules.' },
    { id: 'bold', name: 'Bold Impact', description: 'High-contrast color banner and section bands.' },
    { id: 'timeline', name: 'Timeline', description: 'Chronological visual guide with a continuous section rail.' },
    { id: 'custom', name: 'Custom canvas', description: 'Build a new visual design with your own page structure, patterns, borders, and section treatments.' }
  ];
  const cvTemplateChoices: Array<{ id: Template; name: string; description: string }> = [
    { id: 'academic', name: 'Academic Traditional', description: 'A formal scholarly CV with a serif masthead, academic section hierarchy, and restrained rules.' },
    { id: 'research', name: 'Research Portfolio', description: 'A spacious research-focused layout for publications, projects, grants, and scholarly work.' },
    { id: 'faculty', name: 'Faculty Dossier', description: 'A polished faculty presentation for appointments, teaching, research, and institutional service.' },
    { id: 'international', name: 'International Academic', description: 'A clear A4-friendly academic format with formal headings and a conventional reading order.' },
    { id: 'scholar', name: 'Contemporary Scholar', description: 'A modern academic design with subtle color, clear research sections, and generous readability.' },
    { id: 'comprehensive', name: 'Comprehensive CV', description: 'A readable long-form layout for extensive publications, presentations, appointments, and funding.' },
    { id: 'cv-custom', name: 'Academic Custom Canvas', description: 'Create a distinct academic design using your own typography, page treatments, borders, patterns, and section styles.' }
  ];
  const templateChoices = isCvStudio ? cvTemplateChoices : resumeTemplateChoices;
  const profile = data.profile;
  let draft: ResumeDraft = {
    fullName: profile.fullName ?? '',
    email: profile.email ?? '',
    phone: profile.phone ?? '',
    location: profile.location ?? '',
    city: profile.city ?? '',
    state: profile.state ?? '',
    postalCode: profile.postalCode ?? '',
    country: profile.country ?? '',
    targetTitle: '',
    targetEmployer: '',
    linkedinUrl: profile.linkedinUrl ?? '',
    portfolioUrl: profile.portfolioUrl ?? '',
    githubUrl: profile.githubUrl ?? '',
    otherLinks: profile.otherLinks ?? '',
    summary: profile.summary ?? '',
    skills: profile.skills ?? '',
    experience: profile.experience ?? '',
    education: profile.education ?? '',
    certifications: profile.certifications ?? '',
    projects: profile.projects ?? '',
    volunteerExperience: profile.volunteerExperience ?? '',
    awards: profile.awards ?? '',
    languages: profile.languages ?? '',
    ...(data.initialContent as Partial<ResumeDraft> | undefined)
  };

  let sections: ResumeSection[] = data.initialSections?.map((section) => ({
    ...section,
    content: section.content ?? ''
  })) ?? (isCvStudio ? [
    { id: 'summary', title: 'Professional Profile', visible: true, content: draft.summary },
    { id: 'education', title: 'Education and Academic Qualifications', visible: true, content: draft.education },
    { id: 'experience', title: 'Academic and Professional Appointments', visible: true, content: draft.experience },
    { id: 'custom-research-interests', title: 'Research Interests and Expertise', visible: true, content: '' },
    { id: 'custom-publications', title: 'Publications', visible: true, content: '' },
    { id: 'custom-presentations', title: 'Presentations and Conferences', visible: true, content: '' },
    { id: 'custom-teaching', title: 'Teaching and Mentoring Experience', visible: true, content: '' },
    { id: 'custom-grants', title: 'Grants, Fellowships and Funding', visible: true, content: '' },
    { id: 'projects', title: 'Research and Selected Projects', visible: Boolean(draft.projects), content: draft.projects },
    { id: 'awards', title: 'Awards and Honors', visible: Boolean(draft.awards), content: draft.awards },
    { id: 'certifications', title: 'Certifications and Licenses', visible: Boolean(draft.certifications), content: draft.certifications },
    { id: 'skills', title: 'Technical and Professional Skills', visible: true, content: draft.skills },
    { id: 'languages', title: 'Languages', visible: Boolean(draft.languages), content: draft.languages },
    { id: 'volunteer', title: 'Community and Volunteer Service', visible: Boolean(draft.volunteerExperience), content: draft.volunteerExperience },
    { id: 'custom-service', title: 'Professional Memberships and Service', visible: true, content: '' },
    { id: 'custom-references', title: 'Academic References', visible: false, content: '' },
    { id: 'links', title: 'Academic Profiles and Identifiers', visible: true, content: '' }
  ] : [
    { id: 'summary', title: 'Professional Summary', visible: true, content: draft.summary },
    { id: 'experience', title: 'Work Experience', visible: true, content: draft.experience },
    { id: 'skills', title: 'Skills', visible: true, content: draft.skills },
    { id: 'education', title: 'Education', visible: true, content: draft.education },
    { id: 'certifications', title: 'Certifications and Licenses', visible: true, content: draft.certifications },
    { id: 'projects', title: 'Projects and Selected Work', visible: Boolean(draft.projects), content: draft.projects },
    { id: 'volunteer', title: 'Volunteer Experience', visible: Boolean(draft.volunteerExperience), content: draft.volunteerExperience },
    { id: 'awards', title: 'Awards and Honors', visible: Boolean(draft.awards), content: draft.awards },
    { id: 'languages', title: 'Languages', visible: Boolean(draft.languages), content: draft.languages },
    { id: 'links', title: 'Professional Links', visible: true, content: '' }
  ]);

  const contactIconFields: Array<{ id: 'location' | 'email' | 'phone'; label: string }> = [
    { id: 'location', label: isCvStudio ? 'Institution / location' : 'Location' },
    { id: 'email', label: 'Email' },
    { id: 'phone', label: 'Phone' }
  ];

  const sectionFields: Record<string, keyof ResumeDraft> = {
    summary: 'summary',
    experience: 'experience',
    skills: 'skills',
    education: 'education',
    certifications: 'certifications',
    projects: 'projects',
    volunteer: 'volunteerExperience',
    awards: 'awards',
    languages: 'languages'
  };

  let template: Template = (data.initialTemplate as Template | undefined) ?? (isCvStudio ? 'academic' : 'modern');
  const resumeDefaultDesign: ResumeDesign = {
    accentColor: '#0A6164', titleColor: '#14292F', bodyColor: '#1F292B',
    bodySize: 9.4, titleSize: 24, subtitleSize: 9, headingSize: 10.5, margin: 50,
    spacing: 'normal', lineSpacing: 1.42, paragraphSpacing: 5, pageSize: 'letter',
    headerStyle: 'rule', headingCase: 'uppercase', titleAlignment: 'left',
    headingAlignment: 'left', dateAlignment: 'right', bulletStyle: 'disc',
    bulletIndent: 9, sectionSpacing: 8, headingRule: false, showPageNumbers: true,
    sectionIcons: {}, contactIcons: {}, pageBackgroundColor: '#FFFFFF',
    pagePattern: 'none', patternColor: '#E7ECF2', pageFrame: 'none',
    frameColor: '#C8D1DC', frameWidth: 1, structure: 'single',
    sectionStyle: 'plain', sectionBackgroundColor: '#0A6164'
  };
  const cvDefaultDesign: ResumeDesign = {
    accentColor: '#6B4A3E', titleColor: '#29211F', bodyColor: '#302B28',
    bodySize: 9.6, titleSize: 25, subtitleSize: 8.8, headingSize: 10.8, margin: 58,
    spacing: 'relaxed', lineSpacing: 1.5, paragraphSpacing: 5.5, pageSize: 'letter',
    headerStyle: 'plain', headingCase: 'title', titleAlignment: 'center',
    headingAlignment: 'left', dateAlignment: 'right', bulletStyle: 'disc',
    bulletIndent: 11, sectionSpacing: 12, headingRule: true, showPageNumbers: true,
    sectionIcons: {}, contactIcons: {}, pageBackgroundColor: '#FFFFFF',
    pagePattern: 'none', patternColor: '#E9E4E0', pageFrame: 'none',
    frameColor: '#D8CBC5', frameWidth: 1, structure: 'single',
    sectionStyle: 'underline', sectionBackgroundColor: '#6B4A3E'
  };
  const defaultDesign = isCvStudio ? cvDefaultDesign : resumeDefaultDesign;
  let design: ResumeDesign = {
    ...defaultDesign,
    ...(data.initialDesign as Partial<ResumeDesign> | undefined)
  };
  let savedDocumentId = data.savedDocumentId ?? '';
  let savedDocumentVersion = data.savedDocumentVersion ?? 0;
  let savedDesigns: SavedResumeDesign[] = data.savedDesigns ?? [];
  let pendingDeleteDesign: SavedResumeDesign | null = null;
  let deleteSavedDesignDialogOpen = false;
  let deleteSavedDesignBusy = false;
  let designName = '';
  let designDescription = '';
  let activeDesignId = '';
  let activeDesignVersion = 0;
  let designSaving = false;
  let designError = '';
  let designFeedback = '';
  let saveSourceKind = data.sourceKind ?? 'profile';
  let saveSourceId = data.sourceId ?? null;
  let lastSavedSignature = '';
  let cjkLocale: 'auto' | 'ja' | 'ko' | 'zh-Hans' | 'zh-Hant' = 'auto';
  let busy = false;
  let errorMessage = '';
  let notice = '';
  let previewBlob: Blob | null = null;
  let previewLoading = false;
  let previewError = '';
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  let previewController: AbortController | undefined;
  let lastScheduledSignature = '';
  let customSectionCount = 0;
  let activeEditorTab: EditorTab = 'content';
  let pdfEditTarget: PdfEditTarget | null = null;
  let pdfEditMatches: PdfEditTarget[] = [];
  let pdfEditValue = '';
  let pdfEditError = '';
  let aiSelectedSectionId = 'summary';
  let aiSelectedExcerpt = '';
  let aiSelectionTarget: PdfEditTarget | null = null;
  let aiJobPostingId = '';
  let aiInstruction = '';
  let aiConsent = false;
  let aiLoading = false;
  let aiError = '';
  let aiSuggestion = '';
  let aiSuggestionProvider = '';
  let aiSuggestionSectionId = '';
  let aiSuggestionSource = '';
  let aiSuggestionTarget: PdfEditTarget | null = null;
  let aiRequestGeneration = 0;


  function normalizeForSearch(value: string): { text: string; starts: number[]; ends: number[] } {
    let text = '';
    const starts: number[] = [];
    const ends: number[] = [];
    for (let index = 0; index < value.length;) {
      const point = value.codePointAt(index);
      if (point === undefined) break;
      const character = String.fromCodePoint(point);
      const end = index + character.length;
      const normalized = character.normalize('NFKC').toLocaleLowerCase('en-US');
      if (/\s/.test(character)) {
        if (text && !text.endsWith(' ')) {
          text += ' ';
          starts.push(index);
          ends.push(end);
        } else if (text.endsWith(' ')) {
          ends[ends.length - 1] = end;
        }
      } else {
        for (const unit of normalized) {
          text += unit;
          starts.push(index);
          ends.push(end);
        }
      }
      index = end;
    }
    const leading = text.match(/^\s*/)?.[0].length ?? 0;
    const trailing = text.match(/\s*$/)?.[0].length ?? 0;
    const finish = Math.max(leading, text.length - trailing);
    return { text: text.slice(leading, finish), starts: starts.slice(leading, finish), ends: ends.slice(leading, finish) };
  }

  function findTextRanges(source: string, selectedText: string): Array<{ start: number; end: number }> {
    const haystack = normalizeForSearch(source);
    const needle = normalizeForSearch(selectedText);
    if (!needle.text) return [];
    const matches: Array<{ start: number; end: number }> = [];
    for (let cursor = 0; cursor <= haystack.text.length - needle.text.length;) {
      const position = haystack.text.indexOf(needle.text, cursor);
      if (position < 0) break;
      const start = haystack.starts[position];
      const end = haystack.ends[position + needle.text.length - 1];
      if (start !== undefined && end !== undefined) matches.push({ start, end });
      cursor = position + needle.text.length;
    }
    return matches;
  }

  function describePdfEditTarget(source: string, target: PdfEditTarget): PdfEditTarget {
    return {
      ...target,
      context: source.slice(Math.max(0, target.start - 36), Math.min(source.length, target.end + 36)).replace(/\s+/g, ' ').trim()
    } as PdfEditTarget;
  }

  function choosePdfEditTarget(target: PdfEditTarget) {
    pdfEditTarget = target;
    pdfEditMatches = [];
    pdfEditValue = target.original;
    pdfEditError = '';
  }

  function openPdfTextEdit(selectedText: string) {
    pdfEditError = '';
    pdfEditTarget = null;
    pdfEditMatches = [];
    pdfEditValue = '';
    const clean = selectedText.trim();
    if (!clean) return;
    const matches: PdfEditTarget[] = [];
    for (const section of sections) {
      for (const range of findTextRanges(section.title, clean)) {
        matches.push(describePdfEditTarget(section.title, {
          kind: 'section-title', sectionId: section.id, label: section.title, ...range,
          original: section.title.slice(range.start, range.end)
        }));
      }
    }
    for (const section of sections) {
      if (!section.visible || section.id === 'links') continue;
      for (const range of findTextRanges(section.content, clean)) {
        matches.push(describePdfEditTarget(section.content, {
          kind: 'section-content', sectionId: section.id, label: section.title, ...range,
          original: section.content.slice(range.start, range.end)
        }));
      }
    }
    const fields: Array<keyof ResumeDraft> = [
      'fullName', 'email', 'phone', 'location', 'targetTitle', 'targetEmployer',
      'linkedinUrl', 'portfolioUrl', 'githubUrl', 'otherLinks'
    ];
    for (const field of fields) {
      const value = draft[field];
      if (!value.trim()) continue;
      for (const range of findTextRanges(value, clean)) {
        matches.push(describePdfEditTarget(value, {
          kind: 'draft-field', field, label: field, ...range,
          original: value.slice(range.start, range.end)
        }));
      }
    }
    const [singleMatch] = matches;
    if (matches.length === 1 && singleMatch) {
      choosePdfEditTarget(singleMatch);
      return;
    }
    if (matches.length > 1) {
      pdfEditMatches = matches.slice(0, 12);
      return;
    }
    pdfEditError = 'That PDF text could not be matched to editable document content. Try selecting a smaller phrase.';
  }

  function applyPdfTextEdit(remove = false) {
    const target = pdfEditTarget;
    if (!target) return;
    if (target.kind === 'section-title') {
      const section = sections.find((item) => item.id === target.sectionId);
      if (!section) return;
      if (section.title.slice(target.start, target.end) !== target.original) {
        pdfEditError = 'This heading changed while the edit was open. Select the text again before applying your change.';
        return;
      }
      const updatedTitle = section.title.slice(0, target.start) + (remove ? '' : pdfEditValue) + section.title.slice(target.end);
      if (remove && !updatedTitle.trim()) updateSectionVisibility(section, false);
      else updateSectionTitle(section, updatedTitle);
    } else {
      const source = target.kind === 'section-content'
        ? sections.find((item) => item.id === target.sectionId)?.content ?? ''
        : draft[target.field];
      if (source.slice(target.start, target.end) !== target.original) {
        pdfEditError = 'This document content changed while the edit was open. Select the text again before applying your change.';
        return;
      }
      let updated = source.slice(0, target.start) + (remove ? '' : pdfEditValue) + source.slice(target.end);
      if (remove) {
        const lineStart = updated.lastIndexOf('\n', Math.max(0, target.start - 1)) + 1;
        const lineEnd = updated.indexOf('\n', target.start);
        const boundedEnd = lineEnd < 0 ? updated.length : lineEnd;
        const line = updated.slice(lineStart, boundedEnd);
        if (!line.trim() || /^\s*[•●▪◦*-]\s*$/.test(line)) {
          updated = updated.slice(0, lineStart > 0 ? lineStart - 1 : 0) +
            updated.slice(lineEnd < 0 ? updated.length : lineEnd + 1);
        }
      }
      if (target.kind === 'section-content') {
        const section = sections.find((item) => item.id === target.sectionId);
        if (section) updateSectionContent(section, updated);
      } else {
        draft = { ...draft, [target.field]: updated };
      }
    }
    pdfEditTarget = null;
    pdfEditMatches = [];
    pdfEditValue = '';
    pdfEditError = '';
    notice = remove ? 'Selected PDF text was removed from the resume.' : 'Selected PDF text was updated.';
  }

  function resetAiRequest() {
    aiRequestGeneration += 1;
    aiLoading = false;
    aiConsent = false;
    aiSuggestion = '';
    aiSuggestionSectionId = '';
    aiSuggestionSource = '';
    aiSuggestionTarget = null;
  }

  function openAiForSection(sectionId: string) {
    resetAiRequest();
    aiSelectedSectionId = sectionId;
    aiSelectedExcerpt = '';
    aiSelectionTarget = null;
    activeEditorTab = 'ai';
    aiError = '';
  }

  function openAiForPdfSelection() {
    const target = pdfEditTarget;
    if (!target || target.kind !== 'section-content') return;
    resetAiRequest();
    aiSelectedSectionId = target.sectionId;
    aiSelectedExcerpt = target.original;
    aiSelectionTarget = { ...target };
    activeEditorTab = 'ai';
    aiError = '';
  }

  function selectAiSection(sectionId: string) {
    resetAiRequest();
    aiSelectedSectionId = sectionId;
    aiSelectedExcerpt = '';
    aiSelectionTarget = null;
    aiError = '';
  }

  function useFullAiSection() {
    resetAiRequest();
    aiSelectedExcerpt = '';
    aiSelectionTarget = null;
  }

  async function requestAiRewrite() {
    const section = sections.find((item) => item.id === aiSelectedSectionId);
    if (!section || section.id === 'links') {
      aiError = 'Choose a section with editable text.';
      return;
    }
    if (aiJobPostingId && !data.ai.jobContextEnabled) {
      aiError = 'Saved-job details are excluded by your AI data-access settings. Enable “Include job posting details and requirements” in Preferences → AI data access, then retry.';
      return;
    }
    if (!aiConsent) {
      aiError = 'Confirm consent before sending this section to the configured AI provider.';
      return;
    }
    const requestGeneration = ++aiRequestGeneration;
    const requestSectionId = section.id;
    const requestTitle = section.title;
    const requestSource = section.content;
    const requestExcerpt = aiSelectedExcerpt;
    const requestTarget = aiSelectionTarget ? { ...aiSelectionTarget } : null;
    const requestInstruction = aiInstruction;
    const requestJobId = aiJobPostingId;
    aiLoading = true;
    aiError = '';
    aiSuggestion = '';
    aiSuggestionSectionId = '';
    aiSuggestionSource = '';
    aiSuggestionTarget = null;
    try {
      const response = await fetch('/api/resume-builder/ai-rewrite', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sectionId: requestSectionId,
          sectionTitle: requestTitle,
          content: requestExcerpt || requestSource,
          selectionOnly: Boolean(requestExcerpt),
          instruction: requestInstruction,
          ...(requestJobId ? { jobPostingId: requestJobId } : {}),
          consent: true
        })
      });
      const result = await response.json() as { content?: string; provider?: string; error?: string };
      if (!response.ok || typeof result.content !== 'string') {
        throw new Error(result.error ?? 'The AI provider could not rewrite this section.');
      }
      if (requestGeneration !== aiRequestGeneration) return;
      aiSuggestion = result.content;
      aiSuggestionProvider = result.provider ?? data.ai.provider;
      aiSuggestionSectionId = requestSectionId;
      aiSuggestionSource = requestSource;
      aiSuggestionTarget = requestTarget;
    } catch (cause) {
      if (requestGeneration === aiRequestGeneration) {
        aiError = cause instanceof Error ? cause.message : 'AI assistance failed. Your draft has not been changed.';
      }
    } finally {
      if (requestGeneration === aiRequestGeneration) {
        aiLoading = false;
        aiConsent = false;
      }
    }
  }

  function applyAiSuggestion() {
    const section = sections.find((item) => item.id === aiSuggestionSectionId);
    if (!section || !aiSuggestion) return;
    if (aiSuggestionTarget?.kind === 'section-content') {
      const target = aiSuggestionTarget;
      if (section.content.slice(target.start, target.end) !== target.original) {
        aiError = 'The selected text changed while the AI suggestion was being prepared. Select it again and retry.';
        return;
      }
      updateSectionContent(section,
        section.content.slice(0, target.start) + aiSuggestion + section.content.slice(target.end));
      pdfEditTarget = null;
      pdfEditValue = '';
    } else {
      if (section.content !== aiSuggestionSource) {
        aiError = 'This section changed while the AI suggestion was being prepared. Generate a new suggestion before applying it.';
        return;
      }
      updateSectionContent(section, aiSuggestion);
    }
    aiSuggestion = '';
    aiInstruction = '';
    aiError = '';
    aiSelectedExcerpt = '';
    aiSelectionTarget = null;
    aiSuggestionSectionId = '';
    aiSuggestionSource = '';
    aiSuggestionTarget = null;
    notice = 'The AI suggestion was applied to ' + section.title + '.';
  }

  function requestContent(): ResumeDraft {
    const content = { ...draft };
    for (const section of sections) {
      const field = sectionFields[section.id];
      if (field) content[field] = section.content;
    }
    return content;
  }

  function requestSections() {
    const defaultTitles: Record<string, string> = {
      summary: 'Professional Summary',
      experience: 'Work Experience',
      skills: 'Skills',
      education: 'Education',
      certifications: 'Certifications and Licenses',
      projects: 'Projects and Selected Work',
      volunteer: 'Volunteer Experience',
      awards: 'Awards and Honors',
      languages: 'Languages',
      links: 'Professional Links'
    };
    return sections.map((section) => {
      const title = section.title.trim() || (defaultTitles[section.id] ?? 'Additional Information');
      return section.id.startsWith('custom-')
        ? { id: section.id, title, visible: section.visible, content: section.content }
        : { id: section.id, title, visible: section.visible };
    });
  }

  function sectionMaxLength(id: string): number {
    const limits: Record<string, number> = {
      summary: 5000, skills: 5000, experience: 12000, education: 8000,
      certifications: 8000, projects: 12000, volunteer: 8000, awards: 5000,
      languages: 3000
    };
    return limits[id] ?? 10000;
  }

  function sectionPlaceholder(section: ResumeSection): string {
    if (!isCvStudio) return 'Add the information you want readers to see…';
    const academicPrompts: Record<string, string> = {
      summary: 'Summarize your academic profile, research focus, disciplinary expertise, and current scholarly interests.',
      education: 'Degree · Field · Institution · Location · Completion date. Include dissertation or thesis title and advisor when relevant.',
      experience: 'Appointment or academic role · Department / institution · Location · Dates. Describe research, teaching, clinical, or institutional responsibilities.',
      'custom-research-interests': 'List research areas, methods, populations, regions, or theoretical approaches. Be specific about your actual expertise.',
      'custom-publications': 'Add complete citations in a consistent style. Separate books, peer-reviewed articles, chapters, reports, working papers, and works in progress as appropriate.',
      'custom-presentations': 'Talk or paper title · Conference / institution · City · Date. Identify invited talks, panels, posters, and conference presentations.',
      'custom-teaching': 'Course or program · Institution · Role · Term / dates. Include curriculum development, supervision, advising, and mentoring.',
      'custom-grants': 'Funding body · Grant / fellowship title · Role · Amount (if public) · Award period. Distinguish awarded, pending, and declined applications.',
      projects: 'Research project · Institution / collaborators · Dates · Your role · Methods and outcomes. Do not imply funding or results that were not achieved.',
      awards: 'Award or honor · Awarding organization · Date. Include the selection basis when useful.',
      certifications: 'Credential · Issuing organization · Date awarded · Expiration date, if applicable.',
      skills: 'Research methods, software, laboratory or clinical techniques, languages, archival skills, and other discipline-relevant capabilities.',
      languages: 'Language · Reading / writing / speaking proficiency. Use accurate, defensible proficiency descriptions.',
      volunteer: 'Academic outreach, community scholarship, public engagement, and relevant service · Organization · Role · Dates.',
      'custom-service': 'Editorial boards, peer review, committee work, professional memberships, conference organization, and disciplinary service.',
      'custom-references': 'Name · Academic title · Institution · Relationship · Professional email. Share references only with their permission.',
      links: 'Add ORCID, Google Scholar, institutional profile, research group, publications repository, and professional website links.'
    };
    return academicPrompts[section.id] ?? 'Add relevant academic and professional evidence. Use one entry per line and include dates or sources where appropriate.';
  }

  function requestBody(format: ExportFormat) {
    return {
      format,
      template,
      cjkLocale: cjkLocale === 'auto' ? undefined : cjkLocale,
      content: requestContent(),
      sections: requestSections(),
      design
    };
  }

  function savedDocumentTitle(): string {
    return isCvStudio
      ? ['CV', draft.fullName].filter(Boolean).join(' · ').slice(0, 180)
      : [draft.fullName, draft.targetTitle || 'Resume'].filter(Boolean).join(' — ').slice(0, 180);
  }

  function currentSaveSignature() {
    return JSON.stringify({
      title: savedDocumentTitle(),
      content: requestContent(),
      sections: requestSections(),
      template,
      design,
      sourceKind: saveSourceKind,
      sourceId: saveSourceId
    });
  }

  async function saveResume(): Promise<boolean> {
    busy = true;
    errorMessage = '';
    notice = '';
    const signature = currentSaveSignature();
    try {
      const response = await fetch('/api/resume-builder/documents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(savedDocumentId ? { id: savedDocumentId, expectedVersion: savedDocumentVersion } : {}),
          title: savedDocumentTitle(),
          content: requestContent(),
          sections: requestSections(),
          template,
          design,
          sourceKind: saveSourceKind,
          sourceId: saveSourceId
        })
      });
      const result = await response.json() as {
        document?: { id: string; version: number };
        error?: string;
      };
      if (!response.ok || !result.document) throw new Error(result.error ?? 'Resume could not be saved.');
      savedDocumentId = result.document.id;
      savedDocumentVersion = result.document.version;
      lastSavedSignature = signature;
      notice = documentKindLabel + ' saved to your document library.';
      return true;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume could not be saved.';
      return false;
    } finally {
      busy = false;
    }
  }



  $: previewSignature = JSON.stringify({ draft, sections, template, design, cjkLocale });

  afterUpdate(() => {
    if (!previewSignature || previewSignature === lastScheduledSignature) return;
    lastScheduledSignature = previewSignature;
    schedulePreview();
  });

  onMount(() => {
    if (savedDocumentId) lastSavedSignature = currentSaveSignature();
    if (previewSignature && !lastScheduledSignature) {
      lastScheduledSignature = previewSignature;
      schedulePreview();
    }
  });

  function schedulePreview() {
    if (previewTimer) clearTimeout(previewTimer);
    previewController?.abort();
    previewTimer = setTimeout(() => {
      void refreshPreview();
    }, 650);
  }

  async function refreshPreview() {
    const signature = previewSignature;
    const controller = new AbortController();
    previewController = controller;
    previewLoading = true;
    previewError = '';
    try {
      const response = await fetch('/api/resume-builder', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(requestBody('pdf')),
        signal: controller.signal
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? 'The PDF preview could not be generated.');
      }
      const blob = await response.blob();
      if (controller.signal.aborted || signature !== previewSignature) return;
      previewBlob = blob;
    } catch (error) {
      if (controller.signal.aborted) return;
      previewError = error instanceof Error ? error.message : 'The PDF preview could not be generated.';
    } finally {
      if (previewController === controller) {
        previewController = undefined;
        previewLoading = false;
      }
    }
  }

  async function download(format: ExportFormat) {
    if (!savedDocumentId || currentSaveSignature() !== lastSavedSignature) {
      const saved = await saveResume();
      if (!saved) return;
      if (currentSaveSignature() !== lastSavedSignature) {
        errorMessage = documentKindLabel + ' content changed while saving. Save again before exporting.';
        return;
      }
    }
    busy = true;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/resume-builder', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(requestBody(format))
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? 'Resume export failed.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = (draft.fullName || documentKindLabel.toLowerCase()).trim().replace(/[^a-z0-9]+/gi, '-') + '-' + documentKindLabel.toLowerCase() + '.' + format;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notice = format.toUpperCase() + ' generated and saved to your document library.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume export failed.';
    } finally {
      busy = false;
    }
  }

  function applyTemplate(value: Template) {
    template = value;
    const presets: Partial<Record<Template, Partial<ResumeDesign>>> = {
      ats: {
        accentColor: '#29405E', titleColor: '#141A22', bodyColor: '#191F26',
        bodySize: 9.2, titleSize: 22, subtitleSize: 9, headingSize: 10, margin: 52,
        spacing: 'normal', lineSpacing: 1.38, paragraphSpacing: 3, pageSize: 'letter',
        headerStyle: 'plain', headingCase: 'uppercase', titleAlignment: 'left',
        headingRule: false, showPageNumbers: true
      },
      modern: {
        accentColor: '#0A6164', titleColor: '#14292F', bodyColor: '#1F292B',
        bodySize: 9.4, titleSize: 24, subtitleSize: 9, headingSize: 10.5, margin: 50,
        spacing: 'normal', lineSpacing: 1.42, paragraphSpacing: 5, pageSize: 'letter',
        headerStyle: 'rule', headingCase: 'uppercase', titleAlignment: 'left',
        headingRule: false, showPageNumbers: true
      },
      compact: {
        accentColor: '#2B4F82', titleColor: '#17243A', bodyColor: '#1F2730',
        bodySize: 8.6, titleSize: 20, subtitleSize: 8.5, headingSize: 9.5, margin: 42,
        spacing: 'compact', lineSpacing: 1.34, paragraphSpacing: 2, pageSize: 'letter',
        headerStyle: 'plain', headingCase: 'uppercase', titleAlignment: 'left',
        headingRule: false, showPageNumbers: true
      },
      executive: {
        accentColor: '#40516D', titleColor: '#1A2940', bodyColor: '#202832',
        bodySize: 9.5, titleSize: 26, subtitleSize: 9, headingSize: 11, margin: 58,
        spacing: 'relaxed', lineSpacing: 1.48, paragraphSpacing: 6, pageSize: 'letter',
        headerStyle: 'banner', headingCase: 'uppercase', titleAlignment: 'center',
        headingRule: true, showPageNumbers: true
      },
      sidebar: {
        accentColor: '#3D4794', titleColor: '#1F2B52', bodyColor: '#222938',
        bodySize: 9.1, titleSize: 23, subtitleSize: 8.8, headingSize: 10.2, margin: 48,
        spacing: 'normal', lineSpacing: 1.4, paragraphSpacing: 4, pageSize: 'letter',
        headerStyle: 'rule', headingCase: 'uppercase', titleAlignment: 'left',
        headingRule: false, showPageNumbers: true
      },
      minimal: {
        accentColor: '#575D63', titleColor: '#202124', bodyColor: '#2E3033',
        bodySize: 9.2, titleSize: 23, subtitleSize: 8.5, headingSize: 9.8, margin: 62,
        spacing: 'relaxed', lineSpacing: 1.52, paragraphSpacing: 6, pageSize: 'letter',
        headerStyle: 'plain', headingCase: 'title', titleAlignment: 'left',
        headingRule: false, showPageNumbers: false
      },
      serif: {
        accentColor: '#6E3844', titleColor: '#38292B', bodyColor: '#2E2829',
        bodySize: 9.4, titleSize: 25, subtitleSize: 9, headingSize: 10.5, margin: 56,
        spacing: 'normal', lineSpacing: 1.46, paragraphSpacing: 5, pageSize: 'letter',
        headerStyle: 'plain', headingCase: 'title', titleAlignment: 'center',
        headingRule: true, showPageNumbers: true
      },
      bold: {
        accentColor: '#59299C', titleColor: '#1F1938', bodyColor: '#22202C',
        bodySize: 9.3, titleSize: 25, subtitleSize: 9, headingSize: 10.5, margin: 50,
        spacing: 'normal', lineSpacing: 1.4, paragraphSpacing: 4.5, pageSize: 'letter',
        headerStyle: 'banner', headingCase: 'uppercase', titleAlignment: 'left',
        headingRule: false, showPageNumbers: true
      },
      timeline: {
        accentColor: '#17644A', titleColor: '#153B2F', bodyColor: '#202E28',
        bodySize: 9.1, titleSize: 24, subtitleSize: 9, headingSize: 10.2, margin: 50,
        spacing: 'normal', lineSpacing: 1.4, paragraphSpacing: 4.5, pageSize: 'letter',
        headerStyle: 'rule', headingCase: 'title', titleAlignment: 'left',
        headingRule: false, showPageNumbers: true
      },
      custom: {
        ...defaultDesign,
        accentColor: '#4F46E5', titleColor: '#17172E', bodyColor: '#292A3D',
        titleSize: 28, headingSize: 11, margin: 48,
        pagePattern: 'dots', patternColor: '#E1E4F0',
        structure: 'left-rail', sectionStyle: 'filled',
        sectionBackgroundColor: '#3730A3', pageFrame: 'corners',
        frameColor: '#A5B4FC'
      }
    };
    const cvPresets: Partial<Record<Template, Partial<ResumeDesign>>> = {
      academic: {
        accentColor: '#6B4A3E', titleColor: '#29211F', bodyColor: '#302B28',
        bodySize: 9.6, titleSize: 25, subtitleSize: 8.8, headingSize: 10.8, margin: 58,
        spacing: 'relaxed', lineSpacing: 1.5, paragraphSpacing: 5.5, pageSize: 'letter',
        headerStyle: 'plain', headingCase: 'title', titleAlignment: 'center',
        headingRule: true, headingAlignment: 'left', dateAlignment: 'right',
        bulletStyle: 'disc', bulletIndent: 11, sectionSpacing: 12, showPageNumbers: true,
        pagePattern: 'none', structure: 'single', sectionStyle: 'underline',
        sectionBackgroundColor: '#6B4A3E'
      },
      research: {
        accentColor: '#3A5668', titleColor: '#1E2C36', bodyColor: '#303840',
        bodySize: 9.7, titleSize: 24, subtitleSize: 8.8, headingSize: 10.5, margin: 62,
        spacing: 'relaxed', lineSpacing: 1.55, paragraphSpacing: 6.5, pageSize: 'letter',
        headerStyle: 'rule', headingCase: 'title', titleAlignment: 'left',
        headingRule: true, headingAlignment: 'left', dateAlignment: 'right',
        bulletStyle: 'dash', bulletIndent: 10, sectionSpacing: 14, showPageNumbers: true,
        pagePattern: 'none', structure: 'single', sectionStyle: 'underline',
        sectionBackgroundColor: '#3A5668'
      },
      faculty: {
        accentColor: '#314B65', titleColor: '#203246', bodyColor: '#2B3540',
        bodySize: 9.8, titleSize: 26, subtitleSize: 9, headingSize: 11.2, margin: 60,
        spacing: 'relaxed', lineSpacing: 1.5, paragraphSpacing: 6, pageSize: 'letter',
        headerStyle: 'banner', headingCase: 'title', titleAlignment: 'center',
        headingRule: false, headingAlignment: 'left', dateAlignment: 'right',
        bulletStyle: 'disc', bulletIndent: 11, sectionSpacing: 13, showPageNumbers: true,
        pagePattern: 'none', structure: 'top-band', sectionStyle: 'outlined',
        sectionBackgroundColor: '#314B65'
      },
      international: {
        accentColor: '#4B6175', titleColor: '#1E2D3C', bodyColor: '#303943',
        bodySize: 9.5, titleSize: 23, subtitleSize: 8.6, headingSize: 10.5, margin: 54,
        spacing: 'normal', lineSpacing: 1.46, paragraphSpacing: 5, pageSize: 'a4',
        headerStyle: 'rule', headingCase: 'title', titleAlignment: 'left',
        headingRule: true, headingAlignment: 'left', dateAlignment: 'right',
        bulletStyle: 'dash', bulletIndent: 10, sectionSpacing: 11, showPageNumbers: true,
        pagePattern: 'none', structure: 'single', sectionStyle: 'underline',
        sectionBackgroundColor: '#4B6175'
      },
      scholar: {
        accentColor: '#315F5B', titleColor: '#173936', bodyColor: '#293A38',
        bodySize: 9.6, titleSize: 25, subtitleSize: 9, headingSize: 10.8, margin: 54,
        spacing: 'relaxed', lineSpacing: 1.5, paragraphSpacing: 5.5, pageSize: 'letter',
        headerStyle: 'rule', headingCase: 'title', titleAlignment: 'left',
        headingRule: true, headingAlignment: 'left', dateAlignment: 'right',
        bulletStyle: 'disc', bulletIndent: 11, sectionSpacing: 12, showPageNumbers: true,
        pagePattern: 'none', structure: 'single', sectionStyle: 'left-accent',
        sectionBackgroundColor: '#315F5B'
      },
      comprehensive: {
        accentColor: '#44566C', titleColor: '#202C3A', bodyColor: '#303943',
        bodySize: 9.25, titleSize: 23, subtitleSize: 8.5, headingSize: 10.2, margin: 46,
        spacing: 'normal', lineSpacing: 1.4, paragraphSpacing: 3.5, pageSize: 'letter',
        headerStyle: 'plain', headingCase: 'title', titleAlignment: 'left',
        headingRule: true, headingAlignment: 'left', dateAlignment: 'right',
        bulletStyle: 'disc', bulletIndent: 10, sectionSpacing: 9, showPageNumbers: true,
        pagePattern: 'none', structure: 'single', sectionStyle: 'numbered',
        sectionBackgroundColor: '#44566C'
      },
      'cv-custom': {
        ...cvDefaultDesign,
        accentColor: '#536B77', titleColor: '#1E313A', bodyColor: '#2E3A40',
        titleSize: 27, headingSize: 11, margin: 52,
        pagePattern: 'none', structure: 'single', sectionStyle: 'underline',
        sectionBackgroundColor: '#536B77', pageFrame: 'thin', frameColor: '#D1DCE2'
      }
    };
    const activePreset = isCvStudio ? cvPresets[value] ?? {} : presets[value] ?? {};
    design = {
      ...defaultDesign,
      ...activePreset,
      sectionStyle: activePreset.sectionStyle ?? (isCvStudio ? 'underline' : value === 'bold' ? 'filled' : value === 'timeline' ? 'left-accent' : 'plain'),
      sectionIcons: { ...design.sectionIcons },
      contactIcons: { ...design.contactIcons }
    };
  }


  function templatePreviewClass(value: Template): string {
    return value;
  }

  function formatIconLabel(value: string): string {
    return value.split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
  }

  function applySavedDesign(saved: SavedResumeDesign) {
    template = saved.template;
    design = {
      ...defaultDesign,
      ...saved.design,
      sectionIcons: { ...saved.design.sectionIcons },
      contactIcons: { ...saved.design.contactIcons }
    };
    designName = saved.name;
    designDescription = saved.description;
    activeDesignId = saved.id;
    activeDesignVersion = saved.version;
    designError = '';
    designFeedback = 'Loaded “' + saved.name + '”. Make changes and update the saved design, or save it as a new design.';
  }

  function duplicateSavedDesign(saved: SavedResumeDesign) {
    applySavedDesign(saved);
    activeDesignId = '';
    activeDesignVersion = 0;
    designName = (saved.name + ' copy').slice(0, 80);
    designFeedback = 'A copy is ready to customize. Save it as a new design.';
  }

  function startNewDesign() {
    activeDesignId = '';
    activeDesignVersion = 0;
    designName = '';
    designDescription = '';
    designError = '';
    template = isCvStudio ? 'cv-custom' : 'custom';
    design = isCvStudio ? {
      ...cvDefaultDesign,
      accentColor: '#536B77',
      titleColor: '#1E313A',
      bodyColor: '#2E3A40',
      titleSize: 27,
      headingSize: 11,
      margin: 52,
      pagePattern: 'none',
      structure: 'single',
      sectionStyle: 'underline',
      sectionBackgroundColor: '#536B77',
      pageFrame: 'thin',
      frameColor: '#D1DCE2'
    } : {
      ...resumeDefaultDesign,
      accentColor: '#4F46E5',
      titleColor: '#17172E',
      bodyColor: '#292A3D',
      titleSize: 28,
      headingSize: 11,
      margin: 48,
      pagePattern: 'dots',
      patternColor: '#E1E4F0',
      structure: 'left-rail',
      sectionStyle: 'filled',
      sectionBackgroundColor: '#3730A3',
      pageFrame: 'corners',
      frameColor: '#A5B4FC'
    };
    designFeedback = isCvStudio
      ? 'Blank academic CV canvas started. Set the page, typography, section treatments, and colors, then save it to the CV design library.'
      : 'Blank custom canvas started. Combine structure, patterns, colors, frames, and section styles, then save it.';
  }
  async function saveCustomDesign(asNew = false) {
    if (!designName.trim()) {
      designError = 'Enter a name for this design.';
      return;
    }
    designSaving = true;
    designError = '';
    designFeedback = '';
    const updateId = asNew ? '' : activeDesignId;
    try {
      const response = await fetch('/api/resume-builder/designs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(updateId ? { id: updateId, expectedVersion: activeDesignVersion } : {}),
          studioKind: studioMode,
          name: designName.trim(),
          description: designDescription.trim(),
          template,
          design
        })
      });
      const result = await response.json() as { design?: SavedResumeDesign; error?: string };
      if (!response.ok || !result.design) throw new Error(result.error ?? 'The design could not be saved.');
      const saved = result.design;
      savedDesigns = [saved, ...savedDesigns.filter((item) => item.id !== saved.id)]
        .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt));
      activeDesignId = saved.id;
      activeDesignVersion = saved.version;
      designName = saved.name;
      designDescription = saved.description;
      designFeedback = asNew
        ? (isCvStudio ? 'New CV design saved to your CV design library.' : 'New design saved to your design library.')
        : (isCvStudio ? 'CV design saved.' : 'Design saved.');
    } catch (cause) {
      designError = cause instanceof Error ? cause.message : 'The design could not be saved.';
    } finally {
      designSaving = false;
    }
  }

  function deleteSavedDesign(saved: SavedResumeDesign) {
    pendingDeleteDesign = saved;
    deleteSavedDesignDialogOpen = true;
  }

  async function confirmDeleteSavedDesign() {
    const saved = pendingDeleteDesign;
    if (!saved || deleteSavedDesignBusy) return;
    deleteSavedDesignBusy = true;
    designError = '';
    designFeedback = '';
    try {
      const response = await fetch('/api/resume-builder/designs/' + encodeURIComponent(saved.id) + '?studioKind=' + studioMode, { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'The design could not be deleted.');
      savedDesigns = savedDesigns.filter((item) => item.id !== saved.id);
      if (activeDesignId === saved.id) {
        activeDesignId = '';
        activeDesignVersion = 0;
      }
      designFeedback = 'Deleted “' + saved.name + '”. Existing documents are unchanged.';
      deleteSavedDesignDialogOpen = false;
      pendingDeleteDesign = null;
    } catch (cause) {
      designError = cause instanceof Error ? cause.message : 'The design could not be deleted.';
    } finally {
      deleteSavedDesignBusy = false;
    }
  }

  function updateDesignSectionIcon(sectionId: string, icon: string) {
    design = { ...design, sectionIcons: { ...design.sectionIcons, [sectionId]: icon } };
  }

  function updateDesignContactIcon(field: 'location' | 'email' | 'phone', icon: string) {
    design = { ...design, contactIcons: { ...design.contactIcons, [field]: icon } };
  }

  function moveSection(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= sections.length) return;
    const next = [...sections];
    const currentSection = next[index];
    const targetSection = next[nextIndex];
    if (!currentSection || !targetSection) return;
    next[index] = targetSection;
    next[nextIndex] = currentSection;
    sections = next;
  }

  function jumpToSection(id: string) {
    activeEditorTab = 'content';
    document.getElementById('resume-section-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function addCustomSection() {
    if (sections.length >= 40) return;
    customSectionCount += 1;
    sections = [...sections, {
      id: 'custom-' + customSectionCount,
      title: 'Additional Information',
      visible: true,
      content: ''
    }];
  }

  function removeCustomSection(id: string) {
    sections = sections.filter((section) => section.id !== id);
  }

  function updateSectionContent(section: ResumeSection, value: string) {
    section.content = value;
    sections = [...sections];
  }

  function updateSectionTitle(section: ResumeSection, value: string) {
    section.title = value;
    sections = [...sections];
  }

  function updateSectionVisibility(section: ResumeSection, value: boolean) {
    section.visible = value;
    sections = [...sections];
  }

  onDestroy(() => {
    if (previewTimer) clearTimeout(previewTimer);
    previewController?.abort();
  });
</script>

<svelte:head>
  <title>{documentKindLabel} Studio · Maxer</title>
  <meta name="description" content={isCvStudio
    ? 'Build, customize, preview, and export an academic curriculum vitae in Maxer.'
    : 'Build, customize, preview, and export a resume in Maxer.'} />
</svelte:head>

<main class="content resume-builder-page">
  <PageHeader
    title={isCvStudio ? 'CV Studio' : 'Resume Studio'}
    description={isCvStudio
      ? 'Build a detailed, multi-page curriculum vitae with academic appointments, research, publications, teaching, grants, presentations, and professional service. Edit the document while the PDF preview updates.'
      : 'Edit every section, rearrange the layout, customize the design, and see the PDF update as you work. Saved versions remain separate from your confirmed profile.'}
  >
    <svelte:fragment slot="actions">
    <a class={isCvStudio ? 'quiet-button' : 'secondary'} href="/resume-builder" aria-current={isCvStudio ? undefined : 'page'}>Resume Studio</a>
    <a class={isCvStudio ? 'secondary' : 'quiet-button'} href="/cv-studio" aria-current={isCvStudio ? 'page' : undefined}>CV Studio</a>
    <a class="quiet-button" href="/resumes">Document library</a>
    <Badge tone={savedDocumentId ? 'success' : 'warning'}>{savedDocumentId ? 'Saved version' : 'New draft'}</Badge>
    <button class="secondary" type="button" onclick={saveResume} disabled={busy}>
      <Icon name="save" size={16} />{savedDocumentId ? 'Save changes' : 'Save ' + documentKindLabel}
    </button>
    <button  class="secondary" type="button" onclick={() => download('docx')} disabled={busy}>
      <Icon name="description" size={16} />Export DOCX
    </button>
    <button  class="primary" type="button" onclick={() => download('pdf')} disabled={busy}>
      <Icon name="picture_as_pdf" size={16} />{busy ? 'Preparing…' : 'Download PDF'}
    </button>
    </svelte:fragment>
  </PageHeader>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <div class="resume-builder-grid">
    <div class="resume-editor">
      <nav class="editor-navigation" aria-label={documentKindLabel + ' editor navigation'}>
        <button type="button" aria-pressed={activeEditorTab === 'personal'} class:active={activeEditorTab === 'personal'} onclick={() => activeEditorTab = 'personal'}>{isCvStudio ? 'Academic identity' : 'Personal'}</button>
        <button type="button" aria-pressed={activeEditorTab === 'content'} class:active={activeEditorTab === 'content'} onclick={() => activeEditorTab = 'content'}>{isCvStudio ? 'Academic record' : 'Content'}</button>
        <button type="button" aria-pressed={activeEditorTab === 'ai'} class:active={activeEditorTab === 'ai'} onclick={() => activeEditorTab = 'ai'}>{isCvStudio ? 'CV assistant' : 'AI help'}</button>
        <button type="button" aria-pressed={activeEditorTab === 'design'} class:active={activeEditorTab === 'design'} onclick={() => activeEditorTab = 'design'}>{isCvStudio ? 'CV design' : 'Design'}</button>
      </nav>
      <section class="panel editor-panel" class:tab-hidden={activeEditorTab !== 'personal'} aria-label={isCvStudio ? 'Academic identity and contact' : 'Personal information'}>
        <div class="panel-heading">
          <div>
            <p class="eyebrow">{isCvStudio ? '01 · ACADEMIC IDENTITY' : '01 · CONTACT'}</p>
            <h2>{isCvStudio ? 'Academic identity and contact' : 'Personal information'}</h2>
          </div>
          <span class="fine-print">Shown at the top</span>
        </div>
        <label>Full name
          <input bind:value={draft.fullName} maxlength="90" required autocomplete="name" />
        </label>
        <div class="form-grid">
          <label>Email
            <input type="email" bind:value={draft.email} maxlength="254" autocomplete="email" />
          </label>
          <label>Phone
            <input bind:value={draft.phone} maxlength="40" autocomplete="tel" />
          </label>
          <label>{isCvStudio ? 'Institution / location' : 'Location'}
            <input bind:value={draft.location} maxlength="100" placeholder={isCvStudio ? 'Department, institution, city, country' : 'City, State'} />
          </label>
        </div>
        {#if isCvStudio}
          <div class="form-grid academic-identity-fields">
            <label>Academic title / credentials
              <input bind:value={draft.targetTitle} maxlength="250" placeholder="e.g. Ph.D. Candidate · Assistant Professor" />
            </label>
            <label>Institution / department
              <input bind:value={draft.targetEmployer} maxlength="250" placeholder="e.g. Department of History, Example University" />
            </label>
          </div>
        {/if}
        <details class="editor-details">
          <summary>{isCvStudio ? 'Academic profiles and additional contact details' : 'More contact details and links'}</summary>
          <div class="form-grid">
            <label>City<input bind:value={draft.city} maxlength="100" /></label>
            <label>State / province<input bind:value={draft.state} maxlength="100" /></label>
            <label>Postal code<input bind:value={draft.postalCode} maxlength="24" /></label>
            <label>Country<input bind:value={draft.country} maxlength="100" /></label>
            <label>{isCvStudio ? 'LinkedIn / professional network URL' : 'LinkedIn URL'}<input type="url" bind:value={draft.linkedinUrl} maxlength="2048" placeholder="https://" /></label>
            <label>{isCvStudio ? 'Academic / professional website URL' : 'Portfolio URL'}<input type="url" bind:value={draft.portfolioUrl} maxlength="2048" placeholder="https://" /></label>
            <label>GitHub URL<input type="url" bind:value={draft.githubUrl} maxlength="2048" placeholder="https://" /></label>
          </div>
          <label>{isCvStudio ? 'Scholarly profiles and identifiers' : 'Other links'}
            <textarea bind:value={draft.otherLinks} rows="3" maxlength="5000" placeholder={isCvStudio
              ? 'ORCID — https://orcid.org/...\nGoogle Scholar — https://scholar.google.com/...\nInstitutional profile — https://...'
              : 'Project name — https://example.com'}></textarea>
          </label>
        </details>
        {#if !isCvStudio}
        <details class="editor-details">
          <summary>Target role (optional)</summary>
          <div class="form-grid">
            <label>Target title<input bind:value={draft.targetTitle} maxlength="250" /></label>
            <label>Target employer<input bind:value={draft.targetEmployer} maxlength="250" /></label>
          </div>
        </details>
        {/if}
      </section>

      <section class="panel editor-panel" class:tab-hidden={activeEditorTab !== 'content'} aria-label={documentKindLabel + ' content'}>
        <div class="panel-heading">
          <div>
            <p class="eyebrow">02 · CONTENT</p>
            <h2>{isCvStudio ? 'CV sections' : 'Resume sections'}</h2>
          </div>
          <span class="fine-print">{sections.filter((section) => section.visible).length} included</span>
        </div>
        <p class="muted">Turn sections on or off, rename headings, edit their content, and move them into the order you want. Changes are reflected in the live PDF preview.</p>

        <nav class="section-jump-nav" aria-label={'Jump to a ' + documentKindLabel.toLowerCase() + ' section'}>
          {#each sections as section (section.id)}
            <button type="button" class:excluded={!section.visible} onclick={() => jumpToSection(section.id)}>{section.title}</button>
          {/each}
        </nav>
        <div class="resume-section-list">
          {#each sections as section, index (section.id)}
            <article id={'resume-section-' + section.id} class:section-hidden={!section.visible} class="resume-section-editor">
              <div class="resume-section-controls">
                <label class="include-section">
                  <input type="checkbox" checked={section.visible} onchange={(event) => updateSectionVisibility(section, event.currentTarget.checked)} />
                  <span>Include</span>
                </label>
                <input class="section-title-input" aria-label="Section heading" value={section.title} maxlength="80" oninput={(event) => updateSectionTitle(section, event.currentTarget.value)} />
                <div class="section-order-actions">
                  <button type="button" class="icon-button" aria-label="Move section up" title="Move up" onclick={() => moveSection(index, -1)} disabled={index === 0}><Icon name="arrow_upward" size={16} /></button>
                  <button type="button" class="icon-button" aria-label="Move section down" title="Move down" onclick={() => moveSection(index, 1)} disabled={index === sections.length - 1}><Icon name="arrow_downward" size={16} /></button>
                  {#if section.id.startsWith('custom-')}
                    <button type="button" class="icon-button remove-section" aria-label="Remove section" title="Remove section" onclick={() => removeCustomSection(section.id)}><Icon name="close" size={16} /></button>
                  {/if}
                </div>
              </div>
              {#if section.id === 'links'}
                <p class="fine-print section-help">Uses the LinkedIn, portfolio, GitHub, and other links entered above.</p>
              {:else}
                <textarea
                  aria-label={section.title + ' content'}
                  rows={section.id === 'experience' || section.id === 'projects' ? 7 : section.id === 'summary' ? 4 : 3}
                  maxlength={sectionMaxLength(section.id)}
                  value={section.content}
                  oninput={(event) => updateSectionContent(section, event.currentTarget.value)}
                  disabled={!section.visible}
                  placeholder={sectionPlaceholder(section)}
                ></textarea>
              {/if}
              {#if section.id !== 'links'}
                <button type="button" class="secondary ai-inline-button" onclick={() => openAiForSection(section.id)}>{isCvStudio ? 'Ask AI to refine' : 'Ask AI to rewrite'}</button>
              {/if}
            </article>
          {/each}
        </div>
        <button class="secondary add-section-button" type="button" onclick={addCustomSection} disabled={sections.length >= 40}>{isCvStudio ? '＋ Add academic section' : '＋ Add custom section'}</button>
        {#if sections.length >= 40}<p class="fine-print">This document has reached the 40-section limit.</p>{/if}
      </section>

      <section class="panel editor-panel ai-editor-panel" class:tab-hidden={activeEditorTab !== 'ai'} aria-label={'AI ' + documentKindLabel.toLowerCase() + ' assistant'}>
        <div class="panel-heading">
          <div>
            <p class="eyebrow">03 · AI ASSISTANT</p>
            <h2>{isCvStudio ? 'Refine an academic section' : 'Rewrite a selected section'}</h2>
          </div>
          <span class="fine-print">{data.ai.provider}</span>
        </div>
        {#if !data.ai.available}
          <p class="muted">Your configured AI provider is not currently available. Enable a local model or configure OpenAI in AI Settings before using this tool.</p>
        {:else}
          <p class="muted">{isCvStudio
            ? 'Choose an academic section and describe the revision you need. Maxer can improve scholarly clarity, organize academic evidence, or help standardize citations. Nothing changes until you review and apply it.'
            : 'Choose a section, describe the result you want, and Maxer will return a suggestion. Nothing changes until you review and apply it.'}</p>
          <label>{isCvStudio ? 'Academic CV section' : 'Resume section'}
            <select value={aiSelectedSectionId} disabled={aiLoading} onchange={(event) => selectAiSection((event.currentTarget as HTMLSelectElement).value)}>
              {#each sections.filter((item) => item.id !== 'links') as section (section.id)}
                <option value={section.id}>{section.title}</option>
              {/each}
            </select>
          </label>
          {#if aiSelectedExcerpt}
            <div class="ai-selection-preview">
              <p class="eyebrow">SELECTED PDF TEXT</p>
              <p>{aiSelectedExcerpt}</p>
              <button type="button" class="secondary" onclick={useFullAiSection}>Use the full section instead</button>
            </div>
          {/if}
          {#if !isCvStudio}
          <label>Use a saved job or application as context
            <select bind:value={aiJobPostingId} disabled={aiLoading}>
              <option value="">No job context</option>
              {#each data.jobOptions as job (job.id)}
                <option value={job.id}>{job.title} — {job.employerName} ({job.status.replaceAll('_', ' ')})</option>
              {/each}
            </select>
          </label>
          {#if aiJobPostingId && !data.ai.jobContextEnabled}
            <p class="error" role="alert">Saved-job details are not being sent because “Include job posting details and requirements” is disabled in AI data-access settings. Enable it in Preferences before requesting a job-targeted rewrite.</p>
          {:else}
            <p class="fine-print">Selected job details are shared only when “Include job posting details and requirements” is enabled in AI data-access settings. The posting can guide relevance but cannot prove your qualifications.</p>
          {/if}
          {/if}
          <label>What should the AI change?
            <textarea bind:value={aiInstruction} rows="5" maxlength="1500" disabled={aiLoading} placeholder={isCvStudio
              ? 'Example: Standardize these publication entries in APA style, preserve every bibliographic detail, and do not invent missing information.'
              : 'Example: Rewrite this summary for an entry-level help desk role. Keep it concise and emphasize the customer support experience already in my profile.'}></textarea>
          </label>
          <label class="include-section ai-consent">
            <input type="checkbox" bind:checked={aiConsent} disabled={aiLoading} />
            <span>I consent to sending this section and the profile information allowed by my AI settings to {data.ai.provider} for this rewrite.</span>
          </label>
          {#if aiError}<p class="error" role="alert">{aiError}</p>{/if}
          <button type="button" class="primary" onclick={requestAiRewrite} disabled={aiLoading || !aiInstruction.trim() || !aiConsent}>
            {aiLoading ? 'Generating suggestion…' : (isCvStudio ? 'Generate academic revision' : 'Generate rewrite')}
          </button>
          {#if aiSuggestion}
            <div class="ai-suggestion">
              <div class="panel-heading">
                <div><p class="eyebrow">SUGGESTED REVISION</p><strong>{aiSuggestionProvider}</strong></div>
                <span class="fine-print">Not applied yet</span>
              </div>
              <textarea aria-label="AI suggestion" rows="9" readonly value={aiSuggestion}></textarea>
              <div class="ai-suggestion-actions">
                <button type="button" class="primary" onclick={applyAiSuggestion}>Apply suggestion</button>
                <button type="button" class="secondary" onclick={() => aiSuggestion = ''}>Discard</button>
              </div>
            </div>
          {/if}
        {/if}
      </section>

      <section class="panel editor-panel" class:tab-hidden={activeEditorTab !== 'design'} aria-label={documentKindLabel + ' design'}>
        <div class="panel-heading">
          <div>
            <p class="eyebrow">{isCvStudio ? '04 · CV DESIGN' : '04 · DESIGN'}</p>
            <h2>{isCvStudio ? 'Academic CV design' : 'Style and layout'}</h2>
          </div>
        </div>

        <div class="design-library">
          <div class="panel-heading">
            <div>
              <p class="eyebrow">{isCvStudio ? 'YOUR CV DESIGN LIBRARY' : 'YOUR DESIGN LIBRARY'}</p>
              <h3>{isCvStudio ? 'Saved CV designs' : 'Saved designs'}</h3>
            </div>
            <span class="fine-print">{savedDesigns.length} saved</span>
          </div>
          <p class="muted">Save your own combinations of layout, colors, typography, and section treatments. Load one to edit it or apply it to the current {documentKindLabel.toLowerCase()}.</p>
          {#if savedDesigns.length}
            <div class="saved-design-grid">
              {#each savedDesigns as saved (saved.id)}
                <article class="saved-design-card" class:active={activeDesignId === saved.id}>
                  <div class="saved-design-card-heading">
                    <strong>{saved.name}</strong>
                    {#if activeDesignId === saved.id}<span class="fine-print">Editing</span>{/if}
                  </div>
                  {#if saved.description}<p>{saved.description}</p>{:else}<p class="muted">No description</p>{/if}
                  <small>{saved.template.toUpperCase()} · Updated {new Date(saved.updatedAt).toLocaleDateString()}</small>
                  <div class="saved-design-actions">
                    <button type="button" class="secondary" onclick={() => applySavedDesign(saved)}>Load &amp; edit</button>
                    <button type="button" class="secondary" onclick={() => duplicateSavedDesign(saved)}>Duplicate</button>
                    <button type="button" class="secondary danger-outline" onclick={() => deleteSavedDesign(saved)}>Delete</button>
                  </div>
                </article>
              {/each}
            </div>
          {:else}
            <p class="empty-designs">{isCvStudio ? 'No custom CV designs saved yet. Customize the academic settings below and save your first CV design.' : 'No custom resume designs saved yet. Customize the settings below and save your first resume design.'}</p>
          {/if}
          <div class="design-save-form">
            <div class="form-grid">
              <label>Design name
                <input bind:value={designName} maxlength="80" placeholder={isCvStudio ? 'e.g. Traditional humanities CV' : 'e.g. Clean blue technical resume'} />
              </label>
              <label>Description
                <input bind:value={designDescription} maxlength="240" placeholder="Optional notes about this design" />
              </label>
            </div>
            {#if designError}<p class="error" role="alert">{designError}</p>{/if}
            {#if designFeedback}<p class="notice" role="status">{designFeedback}</p>{/if}
            <div class="saved-design-actions">
              <button type="button" class="primary" onclick={() => saveCustomDesign(false)} disabled={designSaving}>
                {designSaving ? 'Saving…' : activeDesignId ? (isCvStudio ? 'Update saved CV design' : 'Update saved design') : (isCvStudio ? 'Save current CV design' : 'Save current design')}
              </button>
              <button type="button" class="secondary" onclick={() => saveCustomDesign(true)} disabled={designSaving}>{isCvStudio ? 'Save as new CV design' : 'Save as new'}</button>
              <button type="button" class="secondary" onclick={startNewDesign}>{isCvStudio ? 'Start an academic design from scratch' : 'Start from scratch'}</button>
            </div>
          </div>
        </div>
        <div class="template-grid" aria-label={documentKindLabel + ' starting designs'}>
          {#each templateChoices as choice (choice.id)}
            <button
              type="button"
              class="template-option"
              class:selected={template === choice.id}
              aria-pressed={template === choice.id}
              onclick={() => applyTemplate(choice.id)}
            >
              <span class={"template-sheet template-" + templatePreviewClass(choice.id)} aria-hidden="true">
                {#if isCvStudio}
                  {#if choice.id === 'academic'}
                    <span class="template-mock-name">Alex Morgan, Ph.D.</span>
                    <span class="template-mock-contact">FACULTY · EMAIL · ORCID</span><span class="template-serif-rule"></span>
                    <span class="template-mock-section">EDUCATION</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                    <span class="template-mock-section">ACADEMIC APPOINTMENTS</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                    <span class="template-mock-section">SELECTED PUBLICATIONS</span><span class="template-mock-line long"></span><span class="template-serif-rule"></span>
                  {:else if choice.id === 'research'}
                    <span class="template-mock-name">Alex Morgan, Ph.D.</span><span class="template-mock-contact">ORCID · RESEARCH PROFILE</span><span class="template-minimal-gap"></span>
                    <span class="template-mock-section">RESEARCH INTERESTS</span><span class="template-mock-line long"></span>
                    <span class="template-mock-section">PUBLICATIONS</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                    <span class="template-mock-section">GRANTS &amp; FELLOWSHIPS</span><span class="template-mock-line medium"></span>
                  {:else if choice.id === 'faculty'}
                    <span class="template-mock-banner"><span class="template-mock-name">Alex Morgan, Ph.D.</span><span class="template-mock-contact">FACULTY · DEPARTMENT · EMAIL</span></span>
                    <span class="template-mock-section">ACADEMIC APPOINTMENTS</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                    <span class="template-mock-section">TEACHING &amp; MENTORING</span><span class="template-mock-line long"></span>
                    <span class="template-mock-section">RESEARCH &amp; FUNDING</span><span class="template-mock-line medium"></span>
                  {:else if choice.id === 'international'}
                    <span class="template-mock-name">Alex Morgan, Ph.D.</span><span class="template-mock-contact">ACADEMIC CV · A4 FORMAT</span><span class="template-serif-rule"></span>
                    <span class="template-mock-section">EDUCATION &amp; QUALIFICATIONS</span><span class="template-mock-line long"></span>
                    <span class="template-mock-section">PROFESSIONAL EXPERIENCE</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                    <span class="template-mock-section">PUBLICATIONS</span><span class="template-mock-line medium"></span>
                  {:else if choice.id === 'scholar'}
                    <span class="template-mock-name">Alex Morgan, Ph.D.</span><span class="template-mock-contact">RESEARCHER · EMAIL · ORCID</span><span class="template-modern-accent"></span>
                    <span class="template-mock-section">RESEARCH PROFILE</span><span class="template-mock-line long"></span>
                    <span class="template-mock-section">SELECTED PUBLICATIONS</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                    <span class="template-mock-section">TEACHING</span><span class="template-mock-line medium"></span>
                  {:else if choice.id === 'comprehensive'}
                    <span class="template-mock-name">Alex Morgan, Ph.D.</span><span class="template-mock-contact">COMPREHENSIVE ACADEMIC CV</span>
                    <span class="template-mock-section">APPOINTMENTS</span><span class="template-mock-line long"></span>
                    <span class="template-mock-section">PUBLICATIONS &amp; PRESENTATIONS</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                    <span class="template-mock-section">GRANTS · AWARDS · SERVICE</span><span class="template-mock-line medium"></span>
                  {:else}
                    <span class="template-custom-accent"></span><span class="template-mock-name">Alex Morgan, Ph.D.</span>
                    <span class="template-mock-contact">YOUR ACADEMIC DESIGN</span>
                    <span class="template-custom-columns">
                      <span><span class="template-custom-block"></span><span class="template-mock-line long"></span><span class="template-mock-line short"></span></span>
                      <span><span class="template-custom-block alt"></span><span class="template-mock-line medium"></span><span class="template-mock-line long"></span></span>
                    </span>
                    <span class="template-mock-section">SCHOLARLY SECTIONS</span><span class="template-mock-line long"></span>
                  {/if}
                {:else if choice.id === 'sidebar'}
                  <span class="template-mock-rail"></span>
                  <span class="template-sidebar-preview">
                    <span class="template-mock-name">Alex Morgan</span>
                    <span class="template-mock-contact">CONTACT</span>
                    <span class="template-sidebar-detail"></span><span class="template-sidebar-detail short"></span>
                    <span class="template-mock-contact">CORE SKILLS</span>
                    <span class="template-sidebar-detail"></span><span class="template-sidebar-detail"></span><span class="template-sidebar-detail short"></span>
                  </span>
                  <span class="template-sidebar-main">
                    <span class="template-mock-section">PROFILE</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                    <span class="template-mock-section">EXPERIENCE</span><span class="template-mock-line long"></span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                    <span class="template-mock-section">EDUCATION</span><span class="template-mock-line medium"></span>
                  </span>
                {:else if choice.id === 'timeline'}
                  <span class="template-mock-name">Alex Morgan</span>
                  <span class="template-mock-contact">MINNEAPOLIS · EMAIL · PHONE</span>
                  <span class="template-timeline-row"><span class="template-timeline-node"></span><span class="template-mock-section">EXPERIENCE</span></span>
                  <span class="template-timeline-entry"><span class="template-mock-line long"></span><span class="template-mock-line medium"></span></span>
                  <span class="template-timeline-row"><span class="template-timeline-node"></span><span class="template-mock-section">EDUCATION</span></span>
                  <span class="template-timeline-entry"><span class="template-mock-line medium"></span></span>
                  <span class="template-timeline-row"><span class="template-timeline-node"></span><span class="template-mock-section">SKILLS</span></span>
                {:else if choice.id === 'custom'}
                  <span class="template-custom-accent"></span>
                  <span class="template-mock-name">Alex Morgan</span>
                  <span class="template-mock-contact">CUSTOM LAYOUT · YOUR STYLE</span>
                  <span class="template-custom-columns">
                    <span><span class="template-custom-block"></span><span class="template-mock-line long"></span><span class="template-mock-line short"></span></span>
                    <span><span class="template-custom-block alt"></span><span class="template-mock-line medium"></span><span class="template-mock-line long"></span></span>
                  </span>
                  <span class="template-mock-section">YOUR SECTIONS</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                {:else if choice.id === 'executive'}
                  <span class="template-mock-banner"><span class="template-mock-name">Alex Morgan</span><span class="template-mock-contact">MINNEAPOLIS · EMAIL · PHONE</span></span>
                  <span class="template-mock-section">LEADERSHIP PROFILE</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                  <span class="template-mock-section">CAREER HIGHLIGHTS</span><span class="template-mock-line long"></span><span class="template-mock-line long"></span><span class="template-mock-line short"></span>
                  <span class="template-mock-section">EDUCATION</span><span class="template-mock-line medium"></span>
                {:else if choice.id === 'bold'}
                  <span class="template-mock-banner"><span class="template-mock-name">ALEX MORGAN</span><span class="template-mock-contact">MINNEAPOLIS · EMAIL · PHONE</span></span>
                  <span class="template-bold-highlight">PROFILE</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                  <span class="template-bold-highlight">EXPERIENCE</span><span class="template-mock-line long"></span><span class="template-mock-line long"></span>
                  <span class="template-bold-highlight">SKILLS</span><span class="template-mock-line medium"></span>
                {:else if choice.id === 'serif'}
                  <span class="template-mock-name">Alex Morgan</span>
                  <span class="template-mock-contact">MINNEAPOLIS · EMAIL · PHONE</span>
                  <span class="template-serif-rule"></span>
                  <span class="template-mock-section">PROFESSIONAL PROFILE</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                  <span class="template-mock-section">EXPERIENCE</span><span class="template-mock-line long"></span><span class="template-mock-line short"></span>
                  <span class="template-serif-rule"></span>
                {:else if choice.id === 'minimal'}
                  <span class="template-mock-name">Alex Morgan</span>
                  <span class="template-mock-contact">Minneapolis · email · phone</span>
                  <span class="template-minimal-gap"></span>
                  <span class="template-mock-section">PROFILE</span><span class="template-mock-line medium"></span>
                  <span class="template-minimal-gap"></span>
                  <span class="template-mock-section">EXPERIENCE</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                {:else if choice.id === 'compact'}
                  <span class="template-mock-name">Alex Morgan</span><span class="template-mock-contact">MINNEAPOLIS · EMAIL · PHONE</span>
                  <span class="template-mock-section">EXPERIENCE</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span><span class="template-mock-line short"></span>
                  <span class="template-mock-section">SKILLS</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                  <span class="template-mock-section">EDUCATION</span><span class="template-mock-line medium"></span>
                {:else if choice.id === 'modern'}
                  <span class="template-mock-rail"></span>
                  <span class="template-mock-name">Alex Morgan</span>
                  <span class="template-mock-contact">MINNEAPOLIS · EMAIL · PHONE</span>
                  <span class="template-modern-accent"></span>
                  <span class="template-mock-section">EXPERIENCE</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span><span class="template-mock-line short"></span>
                  <span class="template-mock-section">EDUCATION</span><span class="template-mock-line medium"></span>
                  <span class="template-mock-section">SKILLS</span><span class="template-mock-line long"></span>
                {:else}
                  <span class="template-mock-name">Alex Morgan</span>
                  <span class="template-mock-contact">Minneapolis · email · phone</span>
                  <span class="template-mock-section">EXPERIENCE</span><span class="template-mock-line long"></span><span class="template-mock-line medium"></span>
                  <span class="template-mock-section">EDUCATION</span><span class="template-mock-line medium"></span>
                {/if}
              </span>
              <span class="template-option-copy">
                <strong>{choice.name}</strong>
                <small>{choice.description}</small>
              </span>
            </button>
          {/each}
        </div>
        <p class="fine-print">{isCvStudio ? 'Academic CV presets are starting points. Use Academic Custom Canvas or Start from scratch to create a new scholarly design.' : 'Resume presets are optional starting points. Use Custom canvas or Start from scratch to build a design that is not based on a Maxer preset.'}</p>
        <div class="design-color-grid">
          <label>Accent color
            <input type="color" bind:value={design.accentColor} />
          </label>
          <label>Name color
            <input type="color" bind:value={design.titleColor} />
          </label>
          <label>Body text color
            <input type="color" bind:value={design.bodyColor} />
          </label>
        </div>
        <div class="design-range">
          <label for="resume-title-size">{isCvStudio ? 'Name and credentials size' : 'Name size'} <strong>{design.titleSize.toFixed(1)} pt</strong></label>
          <input id="resume-title-size" type="range" min="18" max="34" step="0.5" bind:value={design.titleSize} />
        </div>
        <div class="design-range">
          <label for="resume-subtitle-size">{isCvStudio ? 'Affiliation and contact line size' : 'Contact line size'} <strong>{design.subtitleSize.toFixed(1)} pt</strong></label>
          <input id="resume-subtitle-size" type="range" min="7" max="13" step="0.5" bind:value={design.subtitleSize} />
        </div>
        <div class="design-range">
          <label for="resume-body-size">Body text size <strong>{design.bodySize.toFixed(1)} pt</strong></label>
          <input id="resume-body-size" type="range" min="7.5" max="12" step="0.1" bind:value={design.bodySize} />
        </div>
        <div class="design-range">
          <label for="resume-heading-size">Section heading size <strong>{design.headingSize.toFixed(1)} pt</strong></label>
          <input id="resume-heading-size" type="range" min="9" max="15" step="0.5" bind:value={design.headingSize} />
        </div>
        <div class="design-range">
          <label for="resume-margin">Page margins <strong>{design.margin} pt</strong></label>
          <input id="resume-margin" type="range" min="32" max="72" step="2" bind:value={design.margin} />
        </div>
        <div class="design-range">
          <label for="resume-line-spacing">Line spacing <strong>{design.lineSpacing.toFixed(2)}×</strong></label>
          <input id="resume-line-spacing" type="range" min="1.1" max="1.9" step="0.05" bind:value={design.lineSpacing} />
        </div>
        <div class="design-range">
          <label for="resume-paragraph-spacing">Paragraph spacing <strong>{design.paragraphSpacing.toFixed(1)} pt</strong></label>
          <input id="resume-paragraph-spacing" type="range" min="0" max="12" step="0.5" bind:value={design.paragraphSpacing} />
        </div>
        <div class="design-range">
          <label for="resume-section-spacing">Section spacing <strong>{design.sectionSpacing.toFixed(1)} pt</strong></label>
          <input id="resume-section-spacing" type="range" min="3" max="24" step="0.5" bind:value={design.sectionSpacing} />
        </div>
        <div class="design-range">
          <label for="resume-bullet-indent">Bullet indentation <strong>{design.bulletIndent.toFixed(1)} pt</strong></label>
          <input id="resume-bullet-indent" type="range" min="4" max="32" step="1" bind:value={design.bulletIndent} />
        </div>
        <div class="custom-canvas-panel">
          <div class="panel-heading">
            <div>
              <p class="eyebrow">CUSTOM CANVAS</p>
              <h3>{isCvStudio ? 'Build a distinct academic design' : 'Build a different visual identity'}</h3>
            </div>
            <span class="fine-print">Independent of presets</span>
          </div>
          <p class="muted">{isCvStudio ? 'Create a scholarly layout with your choice of typography, page structure, subtle patterns, borders, and academic section treatments. The live PDF preview updates as you work.' : 'Combine page structure, decorative patterns, borders, and section treatments. The live PDF preview updates as you work, and saved designs retain every setting.'}</p>
          <div class="form-grid">
            <label>Page structure
              <select bind:value={design.structure}>
                <option value="single">Open single column</option>
                <option value="left-rail">Left accent rail</option>
                <option value="right-rail">Right accent rail</option>
                <option value="top-band">Full-width top band</option>
              </select>
            </label>
            <label>Section treatment
              <select bind:value={design.sectionStyle}>
                <option value="plain">Plain headings</option>
                <option value="underline">Underlined headings</option>
                <option value="filled">Filled color bands</option>
                <option value="outlined">Outlined heading boxes</option>
                <option value="left-accent">Side accent marker</option>
                <option value="numbered">Numbered headings</option>
              </select>
            </label>
            <label>Page pattern
              <select bind:value={design.pagePattern}>
                <option value="none">No pattern</option>
                <option value="dots">Dot field</option>
                <option value="grid">Technical grid</option>
                <option value="diagonal">Diagonal lines</option>
                <option value="crosshatch">Crosshatch</option>
                <option value="waves">Wave lines</option>
              </select>
            </label>
            <label>Page frame
              <select bind:value={design.pageFrame}>
                <option value="none">No frame</option>
                <option value="thin">Thin border</option>
                <option value="double">Double border</option>
                <option value="corners">Corner marks</option>
              </select>
            </label>
          </div>
          <div class="design-color-grid">
            <label>Page background
              <input type="color" bind:value={design.pageBackgroundColor} />
            </label>
            <label>Pattern color
              <input type="color" bind:value={design.patternColor} />
            </label>
            <label>Frame color
              <input type="color" bind:value={design.frameColor} />
            </label>
            <label>Section fill
              <input type="color" bind:value={design.sectionBackgroundColor} />
            </label>
          </div>
          <div class="design-range">
            <label for="resume-frame-width">Frame thickness <strong>{design.frameWidth.toFixed(1)} pt</strong></label>
            <input id="resume-frame-width" type="range" min="0.5" max="4" step="0.25" bind:value={design.frameWidth} />
          </div>
        </div>
        <div class="form-grid">
          <label>Spacing preset
            <select bind:value={design.spacing}>
              <option value="compact">Compact</option>
              <option value="normal">Balanced</option>
              <option value="relaxed">Relaxed</option>
            </select>
          </label>
          <label>Name alignment
            <select bind:value={design.titleAlignment}>
              <option value="left">Left</option>
              <option value="center">Centered</option>
            </select>
          </label>
          <label>Section heading alignment
            <select bind:value={design.headingAlignment}>
              <option value="left">Left</option>
              <option value="center">Centered</option>
              <option value="right">Right</option>
            </select>
          </label>
          <label>Employment date alignment
            <select bind:value={design.dateAlignment}>
              <option value="left">Left</option>
              <option value="center">Centered</option>
              <option value="right">Right</option>
            </select>
          </label>
          <label>Bullet marker
            <select bind:value={design.bulletStyle}>
              <option value="disc">Round</option>
              <option value="square">Square</option>
              <option value="dash">Dash</option>
              <option value="arrow">Arrow</option>
              <option value="numbered">Numbered</option>
            </select>
          </label>
          <label>Page size
            <select bind:value={design.pageSize}>
              <option value="letter">US Letter</option>
              <option value="a4">A4</option>
            </select>
          </label>
          <label>Header treatment
            <select bind:value={design.headerStyle}>
              <option value="plain">Plain</option>
              <option value="rule">Accent rule</option>
              <option value="banner">Color banner</option>
            </select>
          </label>
          <label>Section heading case
            <select bind:value={design.headingCase}>
              <option value="uppercase">UPPERCASE</option>
              <option value="title">Title Case</option>
            </select>
          </label>
        </div>
        <label class="include-section design-toggle">
          <input type="checkbox" bind:checked={design.headingRule} />
          <span>Draw a line beneath section headings</span>
        </label>
        <label class="include-section design-toggle">
          <input type="checkbox" bind:checked={design.showPageNumbers} />
          <span>Show PDF page numbers</span>
        </label>
        <label>PDF character style
          <select bind:value={cjkLocale}>
            <option value="auto">Automatic language detection</option>
            <option value="ja">Japanese</option>
            <option value="zh-Hans">Simplified Chinese</option>
            <option value="zh-Hant">Traditional Chinese</option>
            <option value="ko">Korean</option>
          </select>
        </label>
        <p class="fine-print">The regional option changes CJK glyph forms in PDF output only.</p>

        <details class="editor-details design-icon-details">
          <summary>Section and contact icons</summary>
          <p class="fine-print">{isCvStudio ? 'Choose icons for academic sections and contact details. They appear in the live CV preview and document exports.' : 'Choose from Maxer’s installed Material Symbols. Icons are included in the resume preview and document exports.'}</p>
          <h3>Section heading icons</h3>
          <div class="design-icon-grid">
            {#each sections as section (section.id)}
              {@const selectedIcon = design.sectionIcons?.[section.id] ?? 'none'}
              <label class="design-icon-row">
                <span>{section.title}</span>
                <Icon name={selectedIcon === 'none' ? 'remove' : selectedIcon} size={20} />
                <select value={selectedIcon} aria-label={section.title + ' icon'} onchange={(event) => updateDesignSectionIcon(section.id, (event.currentTarget as HTMLSelectElement).value)}>
                  <option value="none">No icon</option>
                  {#each ICON_OPTIONS as iconName (iconName)}
                    <option value={iconName}>{formatIconLabel(iconName)}</option>
                  {/each}
                </select>
              </label>
            {/each}
          </div>
          <h3>Contact icons</h3>
          <div class="design-icon-grid">
            {#each contactIconFields as item (item.id)}
              {@const selectedIcon = design.contactIcons?.[item.id] ?? 'none'}
              <label class="design-icon-row">
                <span>{item.label}</span>
                <Icon name={selectedIcon === 'none' ? 'remove' : selectedIcon} size={20} />
                <select value={selectedIcon} aria-label={item.label + ' icon'} onchange={(event) => updateDesignContactIcon(item.id, (event.currentTarget as HTMLSelectElement).value)}>
                  <option value="none">No icon</option>
                  {#each ICON_OPTIONS as iconName (iconName)}
                    <option value={iconName}>{formatIconLabel(iconName)}</option>
                  {/each}
                </select>
              </label>
            {/each}
          </div>
        </details>

      </section>

      <div class="export-actions">
        <button class="primary" type="button" onclick={() => download('pdf')} disabled={busy}>{busy ? 'Preparing…' : 'Download PDF'}</button>
        <button class="secondary" type="button" onclick={() => download('docx')} disabled={busy}>Download DOCX</button>
        <button class="secondary" type="button" onclick={() => download('txt')} disabled={busy}>Download TXT</button>
      </div>
    </div>

    <aside class="resume-preview-panel">
      <div class="preview-toolbar">
        <div>
          <p class="eyebrow">LIVE PREVIEW</p>
          <h2>{documentKindLabel} PDF</h2>
        </div>
        <div class="preview-status" role="status" aria-live="polite">
          {#if previewLoading}<span class="preview-dot updating"></span> Updating
          {:else if previewError}<span class="preview-dot"></span> Needs attention
          {:else if previewBlob}<span class="preview-dot ready"></span> Up to date
          {:else}<span class="preview-dot"></span> Preparing
          {/if}
        </div>
      </div>
      {#if previewError}
        <p class="error" role="alert">{previewError}</p>
        <button class="secondary" type="button" onclick={() => { lastScheduledSignature = ''; schedulePreview(); }}>Retry preview</button>
      {/if}
      <ResumePdfViewer pdf={previewBlob} onTextClick={openPdfTextEdit} />
      {#if pdfEditMatches.length}
        <section class="pdf-edit-panel">
          <div class="panel-heading">
            <div><p class="eyebrow">DIRECT PDF EDIT</p><h3>Choose where this text appears</h3></div>
            <span class="fine-print">{pdfEditMatches.length} matching locations</span>
          </div>
          <p class="fine-print">The same text appears more than once. Choose the matching location before editing or deleting it.</p>
          <div class="pdf-edit-match-list">
            {#each pdfEditMatches as match, index}
              <button type="button" class="pdf-edit-match" onclick={() => choosePdfEditTarget(match)}>
                <strong>{match.label}</strong>
                <span>{match.context || match.original}</span>
                <small>Match {index + 1}</small>
              </button>
            {/each}
          </div>
          <button type="button" class="secondary" onclick={() => pdfEditMatches = []}>Cancel</button>
        </section>
      {:else if pdfEditTarget}
        <section class="pdf-edit-panel">
          <div class="panel-heading">
            <div><p class="eyebrow">DIRECT PDF EDIT</p><h3>Edit selected text</h3></div>
            <span class="fine-print">{pdfEditTarget.label}</span>
          </div>
          <p class="fine-print">Selected text: “{pdfEditTarget.original}”</p>
          {#if pdfEditTarget.kind === 'section-title' && pdfEditValue === pdfEditTarget.original}
            <p class="fine-print">Deleting the entire heading removes its section. Deleting only part changes the heading text.</p>
          {/if}
          <textarea bind:value={pdfEditValue} rows="3" maxlength="12000" aria-label="Edit selected PDF text"></textarea>
          {#if pdfEditError}<p class="error" role="alert">{pdfEditError}</p>{/if}
          <div class="pdf-edit-actions">
            {#if pdfEditTarget.kind === 'section-content'}
              <button type="button" class="secondary" onclick={openAiForPdfSelection}>Rewrite this selection with AI</button>
            {/if}
            <button type="button" class="primary" onclick={() => applyPdfTextEdit(false)}>Apply edit</button>
            <button type="button" class="secondary danger-outline" onclick={() => applyPdfTextEdit(true)}>Delete selected text</button>
            <button type="button" class="secondary" onclick={() => { pdfEditTarget = null; pdfEditMatches = []; pdfEditValue = ''; pdfEditError = ''; }}>Cancel</button>
          </div>
        </section>
      {:else if pdfEditError}
        <p class="error pdf-edit-error" role="alert">{pdfEditError}</p>
      {/if}
      <p class="fine-print preview-footnote">Select Edit PDF, then click text to edit or delete it. Changes also update DOCX and TXT exports.</p>
    </aside>
  </div>
  <Dialog bind:open={deleteSavedDesignDialogOpen} title={isCvStudio ? 'Delete saved CV design?' : 'Delete saved resume design?'} description={isCvStudio
    ? 'This removes the design from your CV design library. Existing CV documents that already use it are unchanged.'
    : 'This removes the design from your Resume design library. Existing resume documents that already use it are unchanged.'}>
    {#if pendingDeleteDesign}
      <p>Delete <strong>{pendingDeleteDesign.name}</strong> from your saved designs?</p>
    {/if}
    <div class="job-actions">
      <button class="danger-button" type="button" onclick={confirmDeleteSavedDesign} disabled={deleteSavedDesignBusy}>{deleteSavedDesignBusy ? 'Deleting…' : 'Delete preset'}</button>
      <button class="secondary" type="button" onclick={() => { deleteSavedDesignDialogOpen = false; pendingDeleteDesign = null; }} disabled={deleteSavedDesignBusy}>Cancel</button>
    </div>
  </Dialog>
</main>

<style>
  .resume-builder-page { max-width: 1540px; }
  .resume-builder-page :global(.ui-page-header) { margin-bottom: 1rem; }
  .resume-builder-page :global(.ui-page-description) { max-width: 740px; }
  .resume-builder-page :global(.ui-page-actions) { align-items: center; }
  .resume-builder-page :global(.ui-page-actions button) { white-space: nowrap; }

  .builder-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 1.5rem; margin: 1rem 0 1.5rem; }
  .builder-heading-actions, .export-actions { display: flex; flex-wrap: wrap; gap: 0.6rem; }
  .resume-builder-grid { display: grid; grid-template-columns: minmax(360px, 0.9fr) minmax(460px, 1.1fr); align-items: start; gap: 1.25rem; }
  .resume-editor { display: grid; gap: 1rem; min-width: 0; }
  .editor-navigation { position: sticky; top: 0.4rem; z-index: 8; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.25rem; padding: 0.35rem; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); box-shadow: none; }
  .editor-navigation button { min-height: 44px; border: 0; border-radius: 8px; background: transparent; color: var(--mx-muted); cursor: pointer; font-size: 0.84rem; font-weight: 650; }
  .editor-navigation button.active { background: var(--mx-surface-muted); color: var(--mx-text); box-shadow: inset 0 0 0 1px var(--mx-border); }
  .editor-navigation button:focus-visible { outline: 2px solid var(--mx-accent); outline-offset: 2px; }
  .tab-hidden { display: none !important; }
  .editor-panel { display: grid; gap: 0.85rem; }
  .panel-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.75rem; }
  .panel-heading h2, .preview-toolbar h2 { margin: 0; font-size: 1.15rem; }
  .panel-heading .eyebrow, .preview-toolbar .eyebrow { margin-bottom: 0.25rem; }
  .editor-panel label { display: grid; gap: 0.35rem; }
  .editor-panel input:not([type="checkbox"]):not([type="color"]):not([type="range"]), .editor-panel textarea, .editor-panel select { width: 100%; min-width: 0; }
  .editor-details { border-top: 1px solid var(--mx-border); padding-top: 0.75rem; }
  .editor-details summary { cursor: pointer; font-weight: 600; }
  .editor-details > :not(summary) { margin-top: 0.8rem; }
  .section-jump-nav { position: sticky; top: 3.5rem; z-index: 5; display: flex; flex-wrap: nowrap; gap: 0.35rem; overflow-x: auto; padding: 0.45rem; border: 1px solid var(--mx-border); border-radius: 10px; background: var(--mx-surface); scrollbar-width: thin; }
  .section-jump-nav button { flex: 0 0 auto; min-height: 44px; padding: 0.35rem 0.6rem; border: 1px solid var(--mx-border); border-radius: 7px; background: var(--mx-surface-muted); color: var(--mx-text); cursor: pointer; font-size: 0.76rem; white-space: nowrap; }
  .section-jump-nav button.excluded { opacity: 0.55; text-decoration: line-through; }
  .section-jump-nav button:focus-visible { outline: 2px solid var(--mx-accent); outline-offset: 2px; }
  .resume-section-list { display: grid; gap: 0.7rem; }
  .resume-section-editor { scroll-margin-top: 6.5rem; border: 1px solid var(--mx-border); border-radius: 12px; padding: 0.75rem; display: grid; gap: 0.65rem; min-width: 0; }
  .resume-section-editor.section-hidden { opacity: 0.72; background: var(--mx-surface-muted); }
  .resume-section-controls { display: grid; grid-template-columns: auto minmax(100px, 1fr) auto; align-items: center; gap: 0.55rem; }
  .include-section { display: flex !important; align-items: center; gap: 0.45rem !important; white-space: nowrap; }
  .include-section input { width: auto !important; }
  .section-title-input { font-weight: 650; }
  .section-order-actions { display: flex; gap: 0.2rem; }
  .icon-button { display:inline-flex; align-items:center; justify-content:center; border: 1px solid var(--mx-border); background: transparent; color: inherit; width: 44px; min-width:44px; height: 44px; min-height:44px; border-radius: 9px; cursor: pointer; font-size: 1rem; }
  .icon-button:disabled { opacity: 0.32; cursor: not-allowed; }
  .remove-section { color: var(--mx-danger); }
  .resume-section-editor textarea { min-height: 82px; resize: vertical; }
  .section-help { margin: 0; }
  .ai-inline-button { justify-self: start; min-height: 44px; padding: 0.35rem 0.65rem; font-size: 0.78rem; }
  .ai-editor-panel .ai-consent { align-items: flex-start; white-space: normal; }
  .ai-editor-panel .ai-consent input { margin-top: 0.2rem; }
  .ai-suggestion { display: grid; gap: 0.7rem; padding: 0.85rem; border: 1px solid var(--mx-border); border-radius: 11px; background: var(--mx-surface-muted); }
  .ai-selection-preview { display: grid; gap: 0.5rem; padding: 0.75rem; border: 1px solid var(--mx-border); border-radius: 9px; background: var(--mx-surface-muted); }
  .ai-selection-preview p { margin: 0; overflow-wrap: anywhere; }
  .ai-selection-preview button { justify-self: start; }
  .ai-suggestion-actions, .pdf-edit-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .add-section-button { justify-self: start; }
  .template-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.7rem; }
  .template-option { display: grid; gap: 0.65rem; justify-items: stretch; padding: 0.6rem; border: 1px solid var(--mx-border); border-radius: 11px; text-align: left; color: inherit; background: transparent; cursor: pointer; min-width: 0; }
  .template-option.selected { border-color: var(--mx-accent-strong); box-shadow: 0 0 0 2px color-mix(in srgb, var(--mx-accent) 20%, transparent); background: var(--mx-surface-muted); }
  .template-option:focus-visible { outline: 2px solid var(--mx-accent); outline-offset: 2px; }
  .template-option-copy { display: grid; gap: 0.2rem; }
  .template-option-copy strong { font-size: 0.88rem; }
  .template-option-copy small { color: var(--mx-muted); font-size: 0.75rem; line-height: 1.35; }
  .template-sheet { position: relative; display: grid; align-content: start; gap: 4px; width: 100%; aspect-ratio: 0.78; padding: 9px 10px; overflow: hidden; border: 1px solid #d8dee5; border-radius: 4px; background: #fff; color: #1f2937; box-shadow: 0 2px 7px rgba(15,23,42,.08); }
  .template-mock-name { display: block; color: #17243a; font-size: clamp(0.55rem, 1vw, 0.76rem); line-height: 1.1; font-weight: 800; }
  .template-mock-contact { display: block; color: #667085; font-size: clamp(0.28rem, .58vw, 0.42rem); white-space: nowrap; }
  .template-mock-section { display: block; margin-top: 7px; padding-bottom: 2px; border-bottom: 1px solid #d7dde4; color: #29405e; font-size: clamp(0.34rem, .65vw, 0.48rem); font-weight: 800; letter-spacing: .06em; }
  .template-mock-line { display: block; width: 80%; height: 3px; border-radius: 3px; background: #d9dfe6; }
  .template-mock-line.long { width: 100%; }
  .template-mock-line.medium { width: 90%; }
  .template-mock-line.short { width: 62%; }
  .template-ats .template-mock-name { font-family: Georgia, 'Times New Roman', serif; color: #111827; font-weight: 600; }
  .template-ats .template-mock-section { color: #111827; border-color: #111827; letter-spacing: 0; }
  .template-modern { padding-left: 17px; border-top: 3px solid #0a6164; }
  .template-modern .template-mock-rail { position: absolute; top: 9px; bottom: 10px; left: 7px; width: 3px; border-radius: 3px; background: #0a6164; }
  .template-modern .template-mock-name { color: #0a6164; }
  .template-modern .template-mock-contact { margin-bottom: 4px; }
  .template-modern .template-mock-section { color: #0a6164; border-color: #0a6164; }
  .template-compact { gap: 2px; padding: 8px; }
  .template-compact .template-mock-name { font-size: clamp(.48rem, .82vw, .61rem); letter-spacing: .02em; }
  .template-compact .template-mock-contact { font-size: clamp(.26rem, .48vw, .34rem); }
  .template-compact .template-mock-section { margin-top: 3px; font-size: clamp(.29rem, .56vw, .4rem); padding-bottom: 1px; }
  .template-compact .template-mock-line { height: 2px; }
  .template-compact .template-mock-line.short { width: 48%; }
  .template-executive { padding: 12px 10px; gap: 5px; }
  .template-mock-banner { display: grid; gap: 3px; padding: 8px 3px; margin: -3px -2px 3px; border-radius: 2px; background: #40516d; }
  .template-executive .template-mock-name, .template-executive .template-mock-contact { text-align: center; color: #fff; }
  .template-executive .template-mock-name { font-size: clamp(.56rem, 1vw, .74rem); }
  .template-executive .template-mock-contact { font-size: clamp(.25rem, .52vw, .37rem); }
  .template-executive .template-mock-section { color: #40516d; border: 0; border-bottom: 1px solid #40516d; text-align: center; letter-spacing: .12em; }
  .template-sidebar { padding-left: 21px; border-left: 12px solid #3d4794; }
  .template-sidebar .template-mock-rail { position: absolute; left: 15px; top: 10px; bottom: 10px; width: 2px; background: #3d4794; }
  .template-sidebar .template-mock-name { color: #1f2b52; }
  .template-sidebar .template-mock-section { color: #3d4794; border-bottom: 2px solid #3d4794; }
  .template-minimal { padding: 13px 14px; gap: 6px; border-color: #e4e4e7; }
  .template-minimal .template-mock-name { color: #202124; font-weight: 500; letter-spacing: .03em; }
  .template-minimal .template-mock-section { color: #575d63; border-bottom: 1px solid #a1a1aa; letter-spacing: 0; }
  .template-minimal .template-mock-line { height: 2px; background: #d4d4d8; }
  .template-serif { padding: 13px 12px; gap: 5px; }
  .template-serif .template-mock-name, .template-serif .template-mock-contact { text-align: center; font-family: Georgia, 'Times New Roman', serif; }
  .template-serif .template-mock-name { color: #38292b; font-weight: 600; }
  .template-serif .template-mock-section { color: #6e3844; font-family: Georgia, 'Times New Roman', serif; border-bottom: 1px solid #6e3844; letter-spacing: 0; }
  .template-bold { padding: 8px 10px; border-top: 7px solid #59299c; }
  .template-bold .template-mock-banner { background: #59299c; margin-top: -2px; padding: 8px 5px; }
  .template-bold .template-mock-section { padding: 3px 4px; color: #fff; background: #59299c; border: 0; letter-spacing: .08em; }
  .template-timeline { padding-left: 17px; }
  .template-timeline .template-mock-section { position: relative; color: #17644a; border: 0; }
  .template-timeline .template-mock-section::before { content: ''; position: absolute; left: -10px; top: 1px; width: 5px; height: 5px; border-radius: 50%; background: #17644a; }
  .template-sidebar-preview { display: grid; align-content: start; gap: 5px; position: absolute; inset: 10px auto 10px 22px; width: 27%; padding-right: 4px; border-right: 1px solid #d8dee5; }
  .template-sidebar-preview .template-mock-name { font-size: clamp(.4rem, .7vw, .55rem); overflow-wrap: anywhere; }
  .template-sidebar-detail { display: block; width: 100%; height: 2px; border-radius: 2px; background: #c7cbd8; }
  .template-sidebar-detail.short { width: 65%; }
  .template-sidebar-main { display: grid; align-content: start; gap: 4px; margin-left: 34%; }
  .template-sidebar-main .template-mock-section { margin-top: 3px; }
  .template-timeline-row { position: relative; display: flex; align-items: center; gap: 5px; margin-top: 5px; padding-left: 8px; }
  .template-timeline-node { position: absolute; left: 0; width: 5px; height: 5px; border-radius: 50%; background: #17644a; }
  .template-timeline-row .template-mock-section { margin: 0; }
  .template-timeline-entry { display: grid; gap: 3px; margin-left: 8px; padding-left: 5px; border-left: 1px solid #9bb8aa; }
  .template-custom-accent { position: absolute; inset: 0 0 auto; height: 5px; background: linear-gradient(90deg, #0a6164 0 38%, #c28c52 38% 66%, #5d65a3 66%); }
  .template-custom-columns { display: grid; grid-template-columns: .85fr 1.15fr; gap: 7px; margin-top: 8px; }
  .template-custom-columns > span { display: grid; align-content: start; gap: 4px; }
  .template-custom-block { display: block; height: 30px; border-radius: 3px; background: #dbe9e8; }
  .template-custom-block.alt { background: #e9e3f1; }
  .template-bold-highlight { display: block; margin-top: 6px; padding: 3px 5px; border-radius: 2px; background: #59299c; color: #fff; font-size: clamp(.29rem, .55vw, .4rem); font-weight: 800; letter-spacing: .08em; }
  .template-serif .template-mock-name, .template-serif .template-mock-contact { text-align: center; }
  .template-serif-rule { display: block; width: 100%; height: 3px; margin: 2px 0; border-top: 1px solid #6e3844; border-bottom: 1px solid #6e3844; }
  .template-minimal-gap { display: block; height: 9px; }
  .template-modern-accent { display: block; width: 35%; height: 3px; margin-top: 3px; border-radius: 2px; background: #0a6164; }
   .template-academic { padding: 13px 12px; border-color: #d8c8bb; background: #fbf8f3; }
   .template-academic .template-mock-name, .template-academic .template-mock-contact { text-align: center; font-family: Georgia, 'Times New Roman', serif; }
   .template-academic .template-mock-name { color: #29211f; font-weight: 600; }
   .template-academic .template-mock-section { color: #6b4a3e; border-bottom: 2px double #6b4a3e; font-family: Georgia, 'Times New Roman', serif; letter-spacing: 0; }
   .template-academic .template-serif-rule { border-color: #6b4a3e; }
   .template-research { padding-left: 20px; border-left: 2px solid #d6e0e6; }
   .template-research::before { position: absolute; top: 10px; bottom: 10px; left: 8px; width: 3px; border-radius: 3px; background: #3a5668; content: ''; }
   .template-research .template-mock-name { color: #1e2c36; font-weight: 600; }
   .template-research .template-mock-section { position: relative; color: #3a5668; border: 0; letter-spacing: .02em; }
   .template-research .template-mock-section::before { position: absolute; top: 1px; left: -12px; width: 5px; height: 5px; border-radius: 50%; background: #3a5668; content: ''; }
   .template-faculty { padding: 11px 9px; gap: 5px; }
   .template-faculty .template-mock-banner { padding: 9px 4px; margin: -3px -2px 5px; background: #314b65; border-radius: 0; }
   .template-faculty .template-mock-name, .template-faculty .template-mock-contact { color: #fff; text-align: center; font-family: Georgia, 'Times New Roman', serif; }
   .template-faculty .template-mock-section { color: #314b65; border-bottom: 1px solid #9aaec0; letter-spacing: .04em; }
   .template-international { padding: 10px 13px; border-radius: 0; border-color: #cbd5df; }
   .template-international .template-mock-name { color: #1e2d3c; font-family: Georgia, 'Times New Roman', serif; font-weight: 600; }
   .template-international .template-mock-section { color: #4b6175; border-bottom: 1px solid #4b6175; letter-spacing: 0; }
   .template-scholar { padding-top: 14px; border-top: 4px solid #315f5b; }
   .template-scholar .template-mock-name { color: #173936; }
   .template-scholar .template-mock-section { color: #315f5b; border-bottom: 1px solid #9ab7b1; }
   .template-scholar .template-modern-accent { width: 50%; background: #315f5b; }
   .template-comprehensive { gap: 2px; padding: 8px; border-color: #cbd5df; counter-reset: cv-section; }
   .template-comprehensive .template-mock-section { margin-top: 4px; color: #44566c; border-bottom: 1px solid #cbd5df; font-size: clamp(.29rem, .56vw, .4rem); counter-increment: cv-section; }
   .template-comprehensive .template-mock-section::before { content: counter(cv-section, decimal-leading-zero) '  '; }
   .template-comprehensive .template-mock-line { height: 2px; }
   .template-cv-custom { padding-top: 15px; border-color: #b8c9d0; background: #f8fbfc; }
   .template-cv-custom .template-custom-accent { height: 7px; background: linear-gradient(90deg, #536b77 0 34%, #b9a18b 34% 67%, #d5e1e5 67%); }
   .template-cv-custom .template-custom-block { background: #d9e5e8; }
   .template-cv-custom .template-custom-block.alt { background: #e8dfd7; }
   .template-cv-custom .template-mock-name { color: #1e313a; font-family: Georgia, 'Times New Roman', serif; }
  .custom-canvas-panel { display: grid; gap: 0.8rem; padding: 0.9rem; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface-muted); }
  .custom-canvas-panel h3 { margin: 0; font-size: 1rem; }
  .custom-canvas-panel > p { margin: 0; }
  .design-color-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.75rem; }
  .design-color-grid input[type="color"] { width: 100%; height: 44px; min-height:44px; padding: 0.15rem; border: 1px solid var(--mx-border); border-radius: 8px; background: transparent; }
  .design-range { display: grid; gap: 0.25rem; }
  .design-range label { display: flex; align-items: center; justify-content: space-between; }
  .design-range input { width: 100%; }
  .design-toggle { margin-top: 0.25rem; }
  .export-actions { padding-bottom: 1rem; }
  .resume-preview-panel { position: sticky; top: 1rem; min-width: 0; border: 1px solid var(--mx-border); border-radius: 14px; overflow: hidden; background: var(--mx-surface); box-shadow: none; }
  .preview-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.9rem 1rem; border-bottom: 1px solid var(--mx-border); }
  .preview-status { display: flex; align-items: center; gap: 0.4rem; font-size: 0.78rem; color: var(--mx-muted); white-space: nowrap; }
  .preview-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mx-muted); }
  .preview-dot.ready { background: var(--mx-success); }
  .preview-dot.updating { background: var(--mx-warning); }

  .pdf-edit-panel { display: grid; gap: 0.65rem; padding: 0.9rem; border-top: 1px solid var(--mx-border); background: var(--mx-surface); }
  .pdf-edit-panel h3 { margin: 0; font-size: 1rem; }
  .pdf-edit-panel .panel-heading { align-items: center; }
  .pdf-edit-panel textarea { width: 100%; min-width: 0; }
  .pdf-edit-match-list { display: grid; gap: 0.45rem; max-height: 280px; overflow: auto; }
  .pdf-edit-match { display: grid; gap: 0.25rem; padding: 0.65rem; border: 1px solid var(--mx-border); border-radius: 8px; background: var(--mx-surface-muted); color: var(--mx-text); text-align: left; cursor: pointer; }
  .pdf-edit-match span { font-size: 0.78rem; font-weight: 400; color: var(--mx-muted); overflow-wrap: anywhere; }
  .pdf-edit-match small { font-size: 0.7rem; color: var(--mx-muted); }
  .pdf-edit-match:focus-visible { outline: 2px solid var(--mx-accent); outline-offset: 2px; }
  .pdf-edit-error { margin: 0.7rem; }
  .preview-footnote { padding: 0.65rem 0.9rem; margin: 0; border-top: 1px solid var(--mx-border); }
  @media (max-width: 1100px) {
    .resume-builder-page :global(.ui-page-header) {
      align-items: flex-start;
      flex-direction: column;
    }
    .resume-builder-page :global(.ui-page-actions) {
      width: 100%;
      min-width: 0;
      flex: 1 1 auto;
    }
  }

  @media (max-width: 1050px) {
    .resume-builder-grid { grid-template-columns: minmax(0, 1fr); }
    .resume-preview-panel { position: static; }

  }
  @media (max-width: 680px) {
    .builder-heading { align-items: flex-start; flex-direction: column; }
    .builder-heading-actions { width: 100%; }
    .export-actions button { flex: 1 1 auto; }
    .resume-section-controls { grid-template-columns: auto minmax(90px, 1fr); }
    .section-order-actions { grid-column: 1 / -1; justify-self: end; }
   .design-color-grid { grid-template-columns: 1fr; }
    .template-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .editor-navigation { top: 0.2rem; }
    .editor-navigation button { font-size: 0.75rem; }
    .pdf-edit-actions button { flex: 1 1 auto; }

  }

  .design-library { display: grid; gap: 0.75rem; padding: 0.9rem; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface-muted); }
  .design-library h3 { margin: 0; font-size: 1rem; }
  .saved-design-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0.65rem; }
  .saved-design-card { display: grid; align-content: start; gap: 0.45rem; min-width: 0; padding: 0.75rem; border: 1px solid var(--mx-border); border-radius: 10px; background: var(--mx-surface); }
  .saved-design-card.active { border-color: var(--mx-accent-strong); box-shadow: 0 0 0 1px var(--mx-accent); }
  .saved-design-card p { min-height: 2.3em; margin: 0; color: var(--mx-muted); font-size: 0.82rem; }
  .saved-design-card small { color: var(--mx-muted); font-size: 0.72rem; }
  .saved-design-card-heading { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
  .saved-design-actions { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .saved-design-actions button { min-height: 44px; padding: 0.35rem 0.55rem; font-size: 0.78rem; }
  .design-save-form { display: grid; gap: 0.65rem; border-top: 1px solid var(--mx-border); padding-top: 0.8rem; }
  .empty-designs { margin: 0; color: var(--mx-muted); font-size: 0.86rem; }
  .design-icon-details { display: grid; gap: 0.8rem; }
  .design-icon-details h3 { margin: 0.35rem 0 0; font-size: 0.92rem; }
  .design-icon-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0.55rem; }
  .design-icon-row { display: grid !important; grid-template-columns: minmax(70px, 1fr) 26px minmax(110px, 1.1fr); align-items: center; gap: 0.5rem !important; padding: 0.55rem; border: 1px solid var(--mx-border); border-radius: 9px; }
  .design-icon-row > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.8rem; }
  .design-icon-row select { min-height: 44px; font-size: 0.76rem; }

</style>
