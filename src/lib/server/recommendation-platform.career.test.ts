import { describe, expect, it } from 'vitest';
import { parseOnetCareerInterestRows, parseOnetOccupationEvidenceRows, parseOnetEducationCategoryRows, parseOnetWorkContextCategoryRows, parseOnetJobZoneRows, parseOnetSoftwareSkillRows, parseOnetTaskRows, parseOnetTransferableSkillRows, parseOnetWorkValueRows } from './recommendation-platform.js';

describe('O*NET career discovery data', () => {
  it('imports item-specific Work Context category descriptions from O*NET 31.0', () => {
    const csv = [
      'Element ID,Element Name,Scale ID,Scale Name,Category,Category Description',
      '4.C.1.a.1,Face-to-Face Discussions,CXP,Context (Categories 1-5),1,No contact with others',
      '4.C.1.a.1,Face-to-Face Discussions,CXP,Context (Categories 1-5),5,Constant contact with others',
      '4.C.1.a.2,Work With or Contribute to a Work Group or Team,CTP,Context Category (Categories 1-3),2,Occasionally important'
    ].join('\n');
    expect(parseOnetWorkContextCategoryRows(csv)).toEqual([
      { elementId: '4.C.1.a.1', scaleId: 'CXP', category: 1, description: 'No contact with others' },
      { elementId: '4.C.1.a.1', scaleId: 'CXP', category: 5, description: 'Constant contact with others' },
      { elementId: '4.C.1.a.2', scaleId: 'CTP', category: 2, description: 'Occasionally important' }
    ]);
  });

  it('imports readable Required Level of Education categories from O*NET 31.0', () => {
    const csv = [
      'Element ID,Element Name,Scale ID,Scale Name,Category,Category Description',
      '2.D.1,Required Level of Education,RL,Required Level of Education,5,Associate degree or other 2-year degree',
      '2.D.1,Required Level of Education,RL,Required Level of Education,6,Bachelor degree',
      '2.D.1,Required Level of Education,RQ,Required Level of Education,6,Bachelor degree or equivalent'
    ].join('\n');
    expect(parseOnetEducationCategoryRows(csv)).toEqual([
      { elementId: '2.D.1', scaleId: 'RL', category: 5, description: 'Associate degree or other 2-year degree' },
      { elementId: '2.D.1', scaleId: 'RL', category: 6, description: 'Bachelor degree' },
      { elementId: '2.D.1', scaleId: 'RQ', category: 6, description: 'Bachelor degree or equivalent' }
    ]);
  });

  it('imports standardized O*NET 31.0 occupation evidence and preserves suppression metadata', () => {
    const csv = [
      'O*NET-SOC Code,Title,Element ID,Element Name,Scale ID,Scale Name,Category,Data Value,N,Standard Error,Lower CI Bound,Upper CI Bound,Recommend Suppress,Not Relevant,Date,Domain Source',
      '15-1252.00,Software Developers,4.A.1.a.1,Getting Information,IM,Importance,,4.12,30,0.2,3.7,4.5,N,N,2026-01,Analyst',
      '15-1252.00,Software Developers,4.A.1.a.1,Getting Information,IM,Importance,3,70,30,0.2,69.5,70.5,Y,N,2026-01,Analyst',
      '15-1252.00,Software Developers,2.B.1.a,Active Listening,IM,Importance,,4.5,28,0.2,4.1,4.9,N,N,2026-01,Analyst',
      ',Invalid,,Missing,IM,Importance,,4.1,20,0.2,3.7,4.5,N,N,2026-01,Analyst'
    ].join('\n');
    expect(parseOnetOccupationEvidenceRows(csv, 'work-activities')).toEqual([
      {
        code: '15-1252.00', domain: 'work-activities', elementId: '4.A.1.a.1',
        elementName: 'Getting Information', scaleId: 'IM', scaleName: 'Importance',
        category: -1, dataValue: 4.12, sampleSize: 30, standardError: 0.2,
        lowerCiBound: 3.7, upperCiBound: 4.5, recommendSuppress: false,
        notRelevant: false, dateUpdated: '2026-01', domainSource: 'Analyst'
      },
      {
        code: '15-1252.00', domain: 'work-activities', elementId: '4.A.1.a.1',
        elementName: 'Getting Information', scaleId: 'IM', scaleName: 'Importance',
        category: 3, dataValue: 70, sampleSize: 30, standardError: 0.2,
        lowerCiBound: 69.5, upperCiBound: 70.5, recommendSuppress: true,
        notRelevant: false, dateUpdated: '2026-01', domainSource: 'Analyst'
      },
      {
        code: '15-1252.00', domain: 'work-activities', elementId: '2.B.1.a',
        elementName: 'Active Listening', scaleId: 'IM', scaleName: 'Importance',
        category: -1, dataValue: 4.5, sampleSize: 28, standardError: 0.2,
        lowerCiBound: 4.1, upperCiBound: 4.9, recommendSuppress: false,
        notRelevant: false, dateUpdated: '2026-01', domainSource: 'Analyst'
      }
    ]);
  });

  it('uses task identifiers as evidence keys for occupation task ratings', () => {
    const csv = [
      'O*NET-SOC Code,Title,Task ID,Task,Scale ID,Scale Name,Category,Data Value,N',
      '15-1252.00,Software Developers,12,"Develop software tests.",IM,Importance,,4.2,24'
    ].join('\n');
    expect(parseOnetOccupationEvidenceRows(csv, 'task-ratings')).toMatchObject([
      { code: '15-1252.00', domain: 'task-ratings', elementId: '12', elementName: 'Develop software tests.', dataValue: 4.2 }
    ]);
  });

  it('imports the current four-level O*NET 31.0 Job Zone mapping and rejects invalid zones', () => {
    const csv = [
      'O*NET-SOC Code,Title,Job Zone,Date,Domain Source',
      '15-1252.00,Software Developers,5,2026-01,Analyst',
      '43-4051.00,Customer Service Representatives,2,2026-01,Analyst',
      '47-2111.00,Electricians,3,2026-01,Analyst',
      '35-2011.00,Cooks,4,2026-01,Analyst',
      '99-9999.00,Invalid,1,2026-01,Analyst',
      '99-9998.00,Invalid,6,2026-01,Analyst'
    ].join('\n');
    expect(parseOnetJobZoneRows(csv)).toEqual([
      { code: '15-1252.00', jobZone: 5 },
      { code: '43-4051.00', jobZone: 2 },
      { code: '47-2111.00', jobZone: 3 },
      { code: '35-2011.00', jobZone: 4 }
    ]);
  });

  it('imports the six Occupational Interest profile scores and ignores high-point labels', () => {
    const csv = [
      'O*NET-SOC Code,Title,Element ID,Element Name,Scale ID,Scale Name,Data Value,Date,Domain Source',
      '29-1141.00,Registered Nurses,1.A.1.a.1,Realistic,OI,Occupational Interests,4.2,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.2,Investigative,OI,Occupational Interests,3.8,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.3,Artistic,OI,Occupational Interests,2.1,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.4,Social,OI,Occupational Interests,5.6,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.5,Enterprising,OI,Occupational Interests,3.2,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.6,Conventional,OI,Occupational Interests,4.9,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.7,Social,IH,High-Point Code,S,2026-01,Analyst',
      '29-1141.00,Registered Nurses,1.A.1.a.8,Unknown,OI,Occupational Interests,3.0,2026-01,Analyst'
    ].join('\n');
    expect(parseOnetCareerInterestRows(csv)).toEqual([
      { code: '29-1141.00', interest: 'R', score: 4.2 },
      { code: '29-1141.00', interest: 'I', score: 3.8 },
      { code: '29-1141.00', interest: 'A', score: 2.1 },
      { code: '29-1141.00', interest: 'S', score: 5.6 },
      { code: '29-1141.00', interest: 'E', score: 3.2 },
      { code: '29-1141.00', interest: 'C', score: 4.9 }
    ]);
  });

  it('preserves quoted task text and classifies core and supplemental statements', () => {
    const csv = [
      'O*NET-SOC Code,Title,Task ID,Task,Task Type',
      '29-1141.00,Registered Nurses,1,"Administer medications, treatments, and immunizations.",Core',
      '29-1141.00,Registered Nurses,2,Maintain patient records.,Supplemental'
    ].join('\n');
    expect(parseOnetTaskRows(csv)).toEqual([
      { code: '29-1141.00', id: '1', text: 'Administer medications, treatments, and immunizations.', type: 'Core' },
      { code: '29-1141.00', id: '2', text: 'Maintain patient records.', type: 'Supplemental' }
    ]);
  });
  it('combines O*NET transferable skill importance and level ratings by occupation and skill', () => {
    const csv = [
      'O*NET-SOC Code,Title,Element ID,Element Name,Scale ID,Scale Name,Data Value,Recommend Suppress,Not Relevant',
      '15-1252.00,Software Developers,1.A.1.a,Problem Solving,IM,Importance,4.5,N,N',
      '15-1252.00,Software Developers,1.A.1.a,Problem Solving,LV,Level,5.8,N,N',
      '15-1252.00,Software Developers,1.A.1.b,Programming,IM,Importance,4.2,N,N',
      '15-1252.00,Software Developers,1.A.1.c,Suppressed,IM,Importance,4.9,Y,N',
      '15-1252.00,Software Developers,1.A.1.c,Suppressed,LV,Level,6.0,Y,N',
      '15-1252.00,Software Developers,1.A.1.d,Not relevant,IM,Importance,4.9,N,Y',
      '15-1252.00,Software Developers,1.A.1.d,Not relevant,LV,Level,6.0,N,Y'
    ].join('\n');
    expect(parseOnetTransferableSkillRows(csv)).toEqual([
      { code: '15-1252.00', elementId: '1.A.1.a', name: 'Problem Solving', importanceScore: 4.5, levelScore: 5.8 }
    ]);
  });

  it('imports software skills and preserves O*NET hot-technology and in-demand flags', () => {
    const csv = [
      'O*NET-SOC Code,Title,Workplace Example,Element ID,Element Name,Hot Technology,In Demand',
      '15-1252.00,Software Developers,Python,1.A.1.a,Application Development,Y,Y',
      '15-1252.00,Software Developers,Git,1.A.1.b,Version Control,N,Y',
      '15-1252.00,Software Developers,,,Fallback software name,Y,N',
      ',Invalid,,1.A.1.c,Invalid,Y,Y'
    ].join('\n');
    expect(parseOnetSoftwareSkillRows(csv)).toEqual([
      { code: '15-1252.00', elementId: '1.A.1.a', name: 'Python', hotTechnology: true, inDemand: true },
      { code: '15-1252.00', elementId: '1.A.1.b', name: 'Git', hotTechnology: false, inDemand: true }
    ]);
  });

  it('imports only O*NET mean-extent work values from the archived tab-delimited release', () => {
    const tsv = [
      ['O*NET-SOC Code','Element ID','Element Name','Scale ID','Data Value','Date','Domain Source'].join('\t'),
      ['15-1252.00','1.B.2.a','Achievement','EX','5.12','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.b','Working Conditions','EX','4.7','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.c','Independence','EX','6.21','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.d','Recognition','EX','5.6','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.g','Recognition','VH','1','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.e','Relationships','EX','4.25','06/2008','Analyst'].join('\t'),
      ['15-1252.00','1.B.2.f','Support','EX','4.8','06/2008','Analyst'].join('\t')
    ].join('\n');
    expect(parseOnetWorkValueRows(tsv)).toEqual([
      { code: '15-1252.00', value: 'achievement', score: 5.12 },
      { code: '15-1252.00', value: 'workingConditions', score: 4.7 },
      { code: '15-1252.00', value: 'independence', score: 6.21 },
      { code: '15-1252.00', value: 'recognition', score: 5.6 },
      { code: '15-1252.00', value: 'relationships', score: 4.25 },
      { code: '15-1252.00', value: 'support', score: 4.8 }
    ]);
  });
});
