import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createResumeBuilderSectionsSchema, resumeBuilderContentSchema } from '#lib/server/resume-content-schema.js';
import type { RequestHandler } from './$types.js';
import { createDocumentDownload, resumeExportBlocks } from '#lib/server/document-export.js';
import { resumeDesignOptionsSchema } from '#lib/server/resume-builder-designs.js';

const contentSchema = resumeBuilderContentSchema;

const sectionsSchema = createResumeBuilderSectionsSchema(20);

const schema = z.object({
  format: z.enum(['pdf', 'docx', 'txt']),
  template: z.enum(['ats', 'modern', 'compact', 'executive', 'sidebar', 'minimal', 'serif', 'bold', 'timeline', 'custom', 'academic', 'research', 'faculty', 'international', 'scholar', 'comprehensive', 'cv-custom']).optional().default('modern'),
  cjkLocale: z.enum(['ja', 'ko', 'zh-Hans', 'zh-Hant']).optional(),
  sections: sectionsSchema.optional(),
  design: resumeDesignOptionsSchema.optional(),
  content: contentSchema
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid resume data.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Correct the resume content before exporting.' }, { status: 400 });
  const content = parsed.data.content;
  const sections = parsed.data.sections?.map(({ content: sectionContent, ...section }) =>
    sectionContent === undefined ? section : { ...section, content: sectionContent }
  );
  const text = [
    content.fullName,
    [content.email, content.phone, content.location].filter(Boolean).join(' | '),
    [content.targetTitle, content.targetEmployer].filter(Boolean).join(' · '),
    content.summary, content.skills, content.experience, content.education, content.certifications,
    content.projects, content.volunteerExperience, content.awards, content.languages,
    [content.linkedinUrl, content.portfolioUrl, content.githubUrl, content.otherLinks].filter(Boolean).join('\n')
  ].filter(Boolean).join('\n\n');
  try {
    return createDocumentDownload(
      parsed.data.format,
      content.fullName + '-resume',
      'Resume',
      text,
      resumeExportBlocks(content, sections, parsed.data.design),
      parsed.data.template,
      parsed.data.cjkLocale,
      parsed.data.design
    );
  } catch {
    return json({ error: 'Resume could not be generated.' }, { status: 422 });
  }
};
