import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { classifyStoredJobs, ensureBuiltinCategories, getCategorySlugsForText } from './categories.js';

const DAY=86400000;
const iso=(value:number)=>new Date(value).toISOString();
export type AnalyticsEventType='job_view'|'job_saved'|'job_application_created'|'job_apply_opened';

export function trackAnalyticsEvent(type:AnalyticsEventType,jobPostingId:string|null,metadata:Record<string,unknown>={}):void {
  const safeMetadata=JSON.stringify(Object.fromEntries(Object.entries(metadata).filter(([key,value])=>
    ['source','origin','action'].includes(key)&&typeof value==='string').map(([key,value])=>[key,String(value).slice(0,80)])));
  const client=getDatabase().sqlite;
  const createdAt=new Date().toISOString();
  client.prepare('INSERT INTO analytics_events(id,event_type,job_posting_id,metadata_json,created_at) VALUES(?,?,?,?,?)')
    .run(randomUUID(),type,jobPostingId,safeMetadata,createdAt);
  client.prepare('DELETE FROM analytics_events WHERE created_at<? OR id NOT IN (SELECT id FROM analytics_events ORDER BY created_at DESC LIMIT 25000)')
    .run(iso(Date.now()-365*DAY));
}

interface AnalyticsDay {
  date:string;
  jobsAdded:number;
  applicationsCreated:number;
  applicationsApplied:number;
}
interface AnalyticsCount { label:string;count:number; }
interface AnalyticsJob {
  id:string;title:string;employerName:string;score:number;locationText:string|null;count:number;
  discoveryScore:number;ageDays:number;sourceCount:number;signals:string[];
}
interface RisingCategory {
  label:string;currentCount:number;previousCount:number;changePercent:number|null;trend:'emerging'|'rising'|'falling'|'steady';
}
interface NewEmployerSignal {
  employerName:string;postingCount:number;roleCount:number;latestSeenAt:string;roles:string[];
}
interface SkillSignal {
  label:string;jobsMentioning:number;sharePercent:number;previousSharePercent:number|null;
  changePercentagePoints:number|null;highMatchSharePercent:number|null;fitLiftPercentagePoints:number|null;trend:'rising'|'falling'|'steady'|'new';
}
interface CalibrationAtK {
  k: number;
  positive: number;
  negative: number;
  judged: number;
  precisionAtK: number | null;
  labelCoverage: number;
}
interface MatchingCalibration {
  positiveLabels: number;
  negativeLabels: number;
  totalLabels: number;
  ready: boolean;
  note: string;
  atK: CalibrationAtK[];
}
interface RecommendationSectionEngagement {
  section: string;
  impressions: number;
  clicks: number;
  feedback: number;
  clickThroughRate: number | null;
}
interface RecommendationEngagement {
  impressions30: number;
  clicks30: number;
  feedback30: number;
  clickThroughRate: number | null;
  sections: RecommendationSectionEngagement[];
}
interface ApplicationOutcomeAnalytics {
  submitted: number;
  responses: number;
  interviews: number;
  offers: number;
  rejections: number;
  withdrawals: number;
  responseRate: number | null;
  interviewRate: number | null;
  offerRate: number | null;
  medianDaysToResponse: number | null;
  medianDaysToInterview: number | null;
}

export interface AnalyticsSnapshot {
  generatedAt:string;
  periodDays:number;
  metrics:{totalJobs:number;jobsAdded30:number;applicationsTotal:number;applicationsCreated30:number;applied30:number;appliedAllTime:number;savedJobs:number;saved30:number;totalSearches:number;views30:number;applyOpens30:number};
  applicationOutcomes: ApplicationOutcomeAnalytics;
  daily:AnalyticsDay[];
  topSearches:AnalyticsCount[];
  topSearchCategories:AnalyticsCount[];
  activeCategories:AnalyticsCount[];
  nicheJobs:AnalyticsJob[];
  risingCategories:RisingCategory[];
  newEmployers:NewEmployerSignal[];
  skillSignals:SkillSignal[];
  matchingCalibration:MatchingCalibration;
  recommendationEngagement:RecommendationEngagement;
  outlookNote:string;
}

function indexAnalyticsCounts(rows: readonly { date: string; count: number }[]): Map<string, number> {
  return new Map(rows.map((row) => [row.date, Number(row.count)]));
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = values.toSorted((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted.length % 2
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
  return Number(value.toFixed(1));
}

function elapsedDays(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const difference = Date.parse(end) - Date.parse(start);
  return Number.isFinite(difference) && difference >= 0 ? difference / DAY : null;
}

function outcomeRate(numerator: number, denominator: number): number | null {
  return denominator ? Number((numerator / denominator).toFixed(3)) : null;
}

function applicationOutcomeAnalytics(): ApplicationOutcomeAnalytics {
  const rows = getDatabase().sqlite.prepare(
    'SELECT a.status,a.applied_at AS appliedAt,' +
    'MIN(CASE WHEN e.to_status IN (\'assessment\',\'interview_requested\',\'interview_scheduled\',\'offer\',\'rejected\') THEN e.occurred_at END) AS firstResponseAt,' +
    'MIN(CASE WHEN e.to_status IN (\'interview_requested\',\'interview_scheduled\') THEN e.occurred_at END) AS firstInterviewAt,' +
    'MAX(CASE WHEN e.to_status IN (\'applied\',\'assessment\',\'interview_requested\',\'interview_scheduled\',\'offer\') THEN 1 ELSE 0 END) AS submittedHistory,' +
    'MAX(CASE WHEN e.to_status IN (\'assessment\',\'interview_requested\',\'interview_scheduled\',\'offer\',\'rejected\') THEN 1 ELSE 0 END) AS responseHistory,' +
    'MAX(CASE WHEN e.to_status IN (\'interview_requested\',\'interview_scheduled\') THEN 1 ELSE 0 END) AS interviewHistory,' +
    'MAX(CASE WHEN e.to_status=\'offer\' THEN 1 ELSE 0 END) AS offerHistory,' +
    'MAX(CASE WHEN e.to_status=\'rejected\' THEN 1 ELSE 0 END) AS rejectionHistory,' +
    'MAX(CASE WHEN e.to_status=\'withdrawn\' THEN 1 ELSE 0 END) AS withdrawalHistory ' +
    'FROM applications a LEFT JOIN application_status_events e ON e.application_id=a.id GROUP BY a.id'
  ).all() as Array<{
    status: string;
    appliedAt: string | null;
    firstResponseAt: string | null;
    firstInterviewAt: string | null;
    submittedHistory: number;
    responseHistory: number;
    interviewHistory: number;
    offerHistory: number;
    rejectionHistory: number;
    withdrawalHistory: number;
  }>;

  const submittedStatuses = new Set(['applied','assessment','interview_requested','interview_scheduled','offer']);
  const responseStatuses = new Set(['assessment','interview_requested','interview_scheduled','offer','rejected']);
  const interviewStatuses = new Set(['interview_requested','interview_scheduled']);
  const submittedRows = rows.filter((row) => Boolean(row.appliedAt) || Number(row.submittedHistory) === 1 || submittedStatuses.has(row.status));
  const responses = submittedRows.filter((row) => Number(row.responseHistory) === 1 || responseStatuses.has(row.status));
  const interviews = submittedRows.filter((row) => Number(row.interviewHistory) === 1 || interviewStatuses.has(row.status));
  const offers = submittedRows.filter((row) => Number(row.offerHistory) === 1 || row.status === 'offer');
  const rejections = submittedRows.filter((row) => Number(row.rejectionHistory) === 1 || row.status === 'rejected');
  const withdrawals = submittedRows.filter((row) => Number(row.withdrawalHistory) === 1 || row.status === 'withdrawn');
  const responseDays = submittedRows.flatMap((row) => {
    const days = elapsedDays(row.appliedAt, row.firstResponseAt);
    return days === null ? [] : [days];
  });
  const interviewDays = submittedRows.flatMap((row) => {
    const days = elapsedDays(row.appliedAt, row.firstInterviewAt);
    return days === null ? [] : [days];
  });
  return {
    submitted: submittedRows.length,
    responses: responses.length,
    interviews: interviews.length,
    offers: offers.length,
    rejections: rejections.length,
    withdrawals: withdrawals.length,
    responseRate: outcomeRate(responses.length, submittedRows.length),
    interviewRate: outcomeRate(interviews.length, submittedRows.length),
    offerRate: outcomeRate(offers.length, submittedRows.length),
    medianDaysToResponse: median(responseDays),
    medianDaysToInterview: median(interviewDays)
  };
}

export function getAnalyticsSnapshot():AnalyticsSnapshot {
  const client=getDatabase().sqlite;
  ensureBuiltinCategories();
  classifyStoredJobs(20000);
  const now=Date.now(), windowStart=now-30*DAY;
  const startIso=iso(windowStart);
  const scalar=(sql:string,...params:unknown[])=>Number((client.prepare(sql).get(...params) as {count?:number}|undefined)?.count??0);
  const metrics={
    totalJobs:scalar('SELECT COUNT(*) AS count FROM job_postings'),
    jobsAdded30:scalar('SELECT COUNT(*) AS count FROM job_postings WHERE first_seen_at>=?',startIso),
    applicationsTotal:scalar('SELECT COUNT(*) AS count FROM applications'),
    applicationsCreated30:scalar('SELECT COUNT(*) AS count FROM applications WHERE created_at>=?',startIso),
    applied30:scalar('SELECT COUNT(*) AS count FROM applications WHERE applied_at IS NOT NULL AND applied_at>=?',startIso),
    appliedAllTime:scalar('SELECT COUNT(*) AS count FROM applications WHERE applied_at IS NOT NULL'),
    savedJobs:scalar(`SELECT COUNT(*) AS count FROM job_dispositions WHERE state='saved'`),
    saved30:scalar(`SELECT COUNT(*) AS count FROM analytics_events WHERE event_type='job_saved' AND created_at>=?`,startIso),
    totalSearches:scalar('SELECT COUNT(*) AS count FROM search_activity'),
    views30:scalar(`SELECT COUNT(*) AS count FROM analytics_events WHERE event_type='job_view' AND created_at>=?`,startIso),
    applyOpens30:scalar(`SELECT COUNT(*) AS count FROM analytics_events WHERE event_type='job_apply_opened' AND created_at>=?`,startIso)
  };
  const daily:AnalyticsDay[]=[];
  const jobsByDay=client.prepare('SELECT substr(first_seen_at,1,10) AS date,COUNT(*) AS count FROM job_postings WHERE first_seen_at>=? GROUP BY substr(first_seen_at,1,10)').all(startIso) as Array<{date:string;count:number}>;
  const createdByDay=client.prepare('SELECT substr(created_at,1,10) AS date,COUNT(*) AS count FROM applications WHERE created_at>=? GROUP BY substr(created_at,1,10)').all(startIso) as Array<{date:string;count:number}>;
  const appliedByDay=client.prepare(`SELECT substr(applied_at,1,10) AS date,COUNT(*) AS count FROM applications WHERE applied_at>=? GROUP BY substr(applied_at,1,10)`).all(startIso) as Array<{date:string;count:number}>;
  const jobsMap=indexAnalyticsCounts(jobsByDay),createdMap=indexAnalyticsCounts(createdByDay),appliedMap=indexAnalyticsCounts(appliedByDay);
  for(let offset=29;offset>=0;offset--){
    const date=iso(now-offset*DAY).slice(0,10);
    daily.push({date,jobsAdded:jobsMap.get(date)??0,applicationsCreated:createdMap.get(date)??0,applicationsApplied:appliedMap.get(date)??0});
  }

  const topSearches=client.prepare(`SELECT trim(search_query) AS label,COUNT(*) AS count FROM search_activity
    WHERE trim(search_query)<>'' GROUP BY lower(trim(search_query)) ORDER BY count DESC,label COLLATE NOCASE LIMIT 8`).all() as AnalyticsCount[];
  const categoryRows=client.prepare(`SELECT c.id,c.slug,c.name,c.color,COUNT(DISTINCT a.job_posting_id) AS jobs,
    COUNT(DISTINCT e.id) AS interactions
    FROM job_categories c LEFT JOIN job_category_assignments a ON a.category_id=c.id
    LEFT JOIN analytics_events e ON e.job_posting_id=a.job_posting_id AND e.event_type IN ('job_view','job_saved','job_application_created','job_apply_opened')
    GROUP BY c.id ORDER BY interactions DESC,jobs DESC,c.name COLLATE NOCASE`).all() as Array<{id:string;slug:string;name:string;color:string;jobs:number;interactions:number}>;
  const activeCategories=categoryRows.filter(row=>row.jobs>0).slice(0,8).map(row=>({label:row.name,count:Number(row.jobs)}));
  const searchedCategoryCounts=new Map<string,number>();
  for(const search of topSearches){
    for(const slug of getCategorySlugsForText(search.label)){
      searchedCategoryCounts.set(slug,(searchedCategoryCounts.get(slug)??0)+Number(search.count));
    }
  }
  const topSearchCategories=categoryRows.map(category=>({label:category.name,count:searchedCategoryCounts.get(category.slug)??0}))
    .filter(row=>row.count>0).toSorted((a,b)=>b.count-a.count).slice(0,6);

  const labels = client.prepare(
    "SELECT SUM(CASE WHEN state IN ('saved','applied') THEN 1 ELSE 0 END) AS positive, " +
    "SUM(CASE WHEN state='hidden' THEN 1 ELSE 0 END) AS negative " +
    "FROM job_dispositions WHERE state IN ('saved','applied','hidden')"
  ).get() as { positive: number | null; negative: number | null };
  const positiveLabels = Number(labels.positive ?? 0);
  const negativeLabels = Number(labels.negative ?? 0);
  const totalLabels = positiveLabels + negativeLabels;
  const atK = [5, 10, 20].map((k): CalibrationAtK => {
    const result = client.prepare(
      "WITH ranked AS ( " +
      "SELECT d.state, ROW_NUMBER() OVER (ORDER BY m.score DESC, j.last_seen_at DESC, j.id) AS position " +
      "FROM job_postings j JOIN job_matches m ON m.job_posting_id = j.id " +
      "LEFT JOIN job_dispositions d ON d.job_posting_id = j.id " +
      "WHERE m.excluded = 0 AND j.status IN ('active','unknown')) " +
      "SELECT SUM(CASE WHEN state IN ('saved','applied') THEN 1 ELSE 0 END) AS positive, " +
      "SUM(CASE WHEN state='hidden' THEN 1 ELSE 0 END) AS negative " +
      "FROM ranked WHERE position <= ?"
    ).get(k) as { positive: number | null; negative: number | null };
    const positive = Number(result.positive ?? 0);
    const negative = Number(result.negative ?? 0);
    const judged = positive + negative;
    return { k, positive, negative, judged, precisionAtK: judged ? positive / judged : null, labelCoverage: judged / k };
  });
  const matchingCalibration: MatchingCalibration = {
    positiveLabels, negativeLabels, totalLabels, ready: totalLabels >= 10, atK,
    note: totalLabels < 10
      ? 'Collect at least 10 saved, applied, or hidden decisions before interpreting these as a useful calibration signal. Unlabelled jobs are not counted as negative.'
      : 'Precision is calculated only among top-ranked jobs with an explicit saved, applied, or hidden decision. Label coverage shows how much of each top-k list has been judged.'
  };
  const eventCounts=client.prepare(`
    SELECT
      COUNT(DISTINCT CASE WHEN event_type='impression' THEN job_posting_id END) AS impressions,
      COUNT(DISTINCT CASE WHEN event_type='click' THEN job_posting_id END) AS clicks,
      SUM(CASE WHEN event_type='feedback' THEN 1 ELSE 0 END) AS feedback
    FROM recommendation_events WHERE created_at>=?
  `).get(startIso) as {impressions:number|null;clicks:number|null;feedback:number|null};
  const recommendationSections=client.prepare(`
    SELECT section,
      COUNT(DISTINCT CASE WHEN event_type='impression' THEN job_posting_id END) AS impressions,
      COUNT(DISTINCT CASE WHEN event_type='click' THEN job_posting_id END) AS clicks,
      SUM(CASE WHEN event_type='feedback' THEN 1 ELSE 0 END) AS feedback
    FROM recommendation_events WHERE created_at>=?
    GROUP BY section ORDER BY impressions DESC,clicks DESC,section COLLATE NOCASE LIMIT 8
  `).all(startIso) as Array<{section:string;impressions:number;clicks:number;feedback:number}>;
  const impressions30=Number(eventCounts.impressions??0);
  const clicks30=Number(eventCounts.clicks??0);
  const recommendationEngagement:RecommendationEngagement={
    impressions30,clicks30,feedback30:Number(eventCounts.feedback??0),
    clickThroughRate:impressions30?clicks30/impressions30:null,
    sections:recommendationSections.map(row=>({
      section:row.section,impressions:Number(row.impressions),clicks:Number(row.clicks),
      feedback:Number(row.feedback),clickThroughRate:Number(row.impressions)?Number(row.clicks)/Number(row.impressions):null
    }))
  };

  const nicheCandidates=client.prepare(`
    SELECT j.id,j.title,j.employer_name AS employerName,j.location_text AS locationText,
      j.first_seen_at AS firstSeenAt,COALESCE(m.score,0) AS score,
      COALESCE(frequency.count,1) AS count,COALESCE(employerFrequency.count,1) AS employerCount,COALESCE(sourceFrequency.count,0) AS sourceCount
    FROM job_postings j
    LEFT JOIN job_matches m ON m.job_posting_id=j.id
    LEFT JOIN job_dispositions d ON d.job_posting_id=j.id
    LEFT JOIN (
      SELECT lower(trim(title)) AS title_key,COUNT(*) AS count FROM job_postings
      WHERE status IN ('active','unknown') GROUP BY lower(trim(title))
    ) frequency ON frequency.title_key=lower(trim(j.title))
    LEFT JOIN (
      SELECT lower(trim(employer_name)) AS employer_key,COUNT(*) AS count FROM job_postings
      WHERE status IN ('active','unknown') GROUP BY lower(trim(employer_name))
    ) employerFrequency ON employerFrequency.employer_key=lower(trim(j.employer_name))
    LEFT JOIN (SELECT job_posting_id,COUNT(DISTINCT source_configuration_id) AS count FROM job_source_records GROUP BY job_posting_id) sourceFrequency
      ON sourceFrequency.job_posting_id=j.id
    WHERE COALESCE(m.score,0)>=45 AND COALESCE(m.excluded,0)=0 AND j.status IN ('active','unknown')
      AND COALESCE(frequency.count,1)<=8 AND COALESCE(j.description_text,'')<>''
      AND COALESCE(d.state,'')<>'hidden' AND j.first_seen_at>=?
    ORDER BY COALESCE(m.score,0) DESC,j.first_seen_at DESC LIMIT 500
  `).all(iso(now-180*DAY)) as Array<{
    id:string;title:string;employerName:string;locationText:string|null;firstSeenAt:string;
    score:number;count:number;employerCount:number;sourceCount:number;
  }>;
  const nicheJobs:AnalyticsJob[]=nicheCandidates.map(row=>{
    const score=Number(row.score),count=Number(row.count),employerCount=Number(row.employerCount),sourceCount=Number(row.sourceCount);
    const ageDays=Math.max(0,Math.floor((now-Date.parse(row.firstSeenAt))/DAY));
    const rarityScore=Math.max(0,100-(Math.log(Math.max(1,count))/Math.log(9))*100);
    const freshnessScore=Math.max(0,100-(ageDays/180)*100);
    const discoveryScore=Math.round(score*.65+rarityScore*.2+freshnessScore*.15);
    const signals:string[]=[];
    if(count<=2)signals.push('Rare title');
    if(ageDays<=7)signals.push('Newly discovered');
    if(score>=75)signals.push('Strong match');
    if(employerCount<=3)signals.push('Few roles from employer');
    if(sourceCount>1)signals.push('Seen across multiple sources');
    return {...row,score,count,sourceCount,ageDays,discoveryScore,signals};
  }).toSorted((a,b)=>b.discoveryScore-a.discoveryScore||b.score-a.score).slice(0,20);

  const currentStart=iso(now-30*DAY),previousStart=iso(now-60*DAY);
  const risingCategoryRows=client.prepare(`
    SELECT c.name AS label,
      SUM(CASE WHEN j.first_seen_at>=? THEN 1 ELSE 0 END) AS currentCount,
      SUM(CASE WHEN j.first_seen_at>=? AND j.first_seen_at<? THEN 1 ELSE 0 END) AS previousCount
    FROM job_postings j
    JOIN job_category_assignments a ON a.job_posting_id=j.id
    JOIN job_categories c ON c.id=a.category_id
    WHERE j.first_seen_at>=? AND j.status IN ('active','unknown')
    GROUP BY c.id
    HAVING SUM(CASE WHEN j.first_seen_at>=? THEN 1 ELSE 0 END)>=2
    ORDER BY currentCount DESC,c.name COLLATE NOCASE LIMIT 10
  `).all(currentStart,previousStart,currentStart,previousStart,currentStart) as Array<{
    label:string;currentCount:number;previousCount:number;
  }>;
  const risingCategories:RisingCategory[]=risingCategoryRows.map(row=>{
    const currentCount=Number(row.currentCount),previousCount=Number(row.previousCount);
    const changePercent=previousCount?Number(((currentCount-previousCount)/previousCount*100).toFixed(1)):null;
    const trend:RisingCategory['trend']=previousCount===0?'emerging':currentCount>previousCount?'rising':currentCount<previousCount?'falling':'steady';
    return {label:row.label,currentCount,previousCount,changePercent,trend};
  }).toSorted((a,b)=>(b.changePercent??(b.trend==='emerging'?100:0))-(a.changePercent??(a.trend==='emerging'?100:0)));

  const newEmployerRows=client.prepare(`
    SELECT employer_name AS employerName,lower(trim(employer_name)) AS employerKey,
      SUM(CASE WHEN status IN ('active','unknown') THEN 1 ELSE 0 END) AS postingCount,
      COUNT(DISTINCT CASE WHEN status IN ('active','unknown') THEN lower(trim(title)) END) AS roleCount,
      MAX(CASE WHEN status IN ('active','unknown') THEN first_seen_at END) AS latestSeenAt
    FROM job_postings
    WHERE trim(employer_name)<>''
    GROUP BY lower(trim(employer_name))
    HAVING SUM(CASE WHEN status IN ('active','unknown') THEN 1 ELSE 0 END)>=2
      AND MIN(first_seen_at)>=?
    ORDER BY postingCount DESC,latestSeenAt DESC LIMIT 8
  `).all(currentStart) as Array<{
    employerName:string;employerKey:string;postingCount:number;roleCount:number;latestSeenAt:string;
  }>;
  const employerRoles=client.prepare(`
    SELECT DISTINCT title FROM job_postings
    WHERE lower(trim(employer_name))=? AND status IN ('active','unknown') AND first_seen_at>=?
    ORDER BY title COLLATE NOCASE LIMIT 4
  `);
  const newEmployers:NewEmployerSignal[]=newEmployerRows.map(row=>({
    employerName:row.employerName,postingCount:Number(row.postingCount),roleCount:Number(row.roleCount),
    latestSeenAt:row.latestSeenAt,
    roles:(employerRoles.all(row.employerKey,currentStart) as Array<{title:string}>).map(item=>item.title)
  }));

  const skillCatalog=[
    {label:'Data analysis',pattern:/\b(data analysis|data analytics|analytical skills)\b/i},
    {label:'SQL & databases',pattern:/\b(sql|mysql|postgres(?:ql)?|database queries)\b/i},
    {label:'Excel & spreadsheets',pattern:/\b(excel|spreadsheets|pivot tables)\b/i},
    {label:'Python',pattern:/\bpython\b/i},
    {label:'Cloud platforms',pattern:/\b(aws|azure|google cloud|gcp)\b/i},
    {label:'Cybersecurity',pattern:/\b(cybersecurity|information security|siem|vulnerability management)\b/i},
    {label:'Linux',pattern:/\blinux\b/i},
    {label:'Customer support',pattern:/\b(customer service|customer support|client support)\b/i},
    {label:'Project management',pattern:/\b(project management|project coordination|agile)\b/i},
    {label:'CRM platforms',pattern:/\b(salesforce|hubspot|crm)\b/i},
    {label:'Power BI & Tableau',pattern:/\b(power bi|tableau)\b/i},
    {label:'Inventory & logistics',pattern:/\b(inventory management|warehouse management|supply chain)\b/i},
    {label:'Bookkeeping & payroll',pattern:/\b(bookkeeping|payroll|accounts payable|accounts receivable)\b/i},
    {label:'Healthcare compliance',pattern:/\b(hipaa|patient records|medical coding)\b/i},
    {label:'Skilled trades',pattern:/\b(hvac|welding|electrical installation|plumbing)\b/i},
    {label:'Forklift & equipment',pattern:/\b(forklift|heavy equipment|powered industrial truck)\b/i}
  ];
  type SkillPostingRow={descriptionText:string;firstSeenAt:string;score:number};
  const skillRowsFor=(startAt:string,endAt:string)=>client.prepare(`
    SELECT j.description_text AS descriptionText,j.first_seen_at AS firstSeenAt,COALESCE(m.score,0) AS score
    FROM job_postings j LEFT JOIN job_matches m ON m.job_posting_id=j.id
    WHERE j.status IN ('active','unknown') AND j.first_seen_at>=? AND j.first_seen_at<?
      AND COALESCE(j.description_text,'')<>''
    ORDER BY j.first_seen_at DESC LIMIT 3000
  `).all(startAt,endAt) as SkillPostingRow[];
  const skillsCurrentStart=iso(now-90*DAY);
  const recentSkills=skillRowsFor(skillsCurrentStart,iso(now+DAY));
  const priorSkills=skillRowsFor(iso(now-180*DAY),skillsCurrentStart);
  const currentHighMatch=recentSkills.filter(row=>Number(row.score)>=70);
  const skillSignals:SkillSignal[]=skillCatalog.map(skill=>{
    const countIn=(rows:SkillPostingRow[])=>rows.reduce((count,row)=>count+(skill.pattern.test(row.descriptionText)?1:0),0);
    const jobsMentioning=countIn(recentSkills),previousCount=countIn(priorSkills);
    const sharePercent=recentSkills.length?Number((jobsMentioning/recentSkills.length*100).toFixed(1)):0;
    const previousSharePercent=priorSkills.length?Number((previousCount/priorSkills.length*100).toFixed(1)):null;
    const changePercentagePoints=previousSharePercent===null?null:Number((sharePercent-previousSharePercent).toFixed(1));
    const highMatchCount=countIn(currentHighMatch);
    const highMatchSharePercent=currentHighMatch.length>=5?Number((highMatchCount/currentHighMatch.length*100).toFixed(1)):null;
    const fitLiftPercentagePoints=highMatchSharePercent===null?null:Number((highMatchSharePercent-sharePercent).toFixed(1));
    const trend:SkillSignal['trend']=changePercentagePoints===null?'new':changePercentagePoints>0.5?'rising':changePercentagePoints<-.5?'falling':'steady';
    return {label:skill.label,jobsMentioning,sharePercent,previousSharePercent,changePercentagePoints,highMatchSharePercent,fitLiftPercentagePoints,trend};
  }).filter(item=>item.jobsMentioning>=2).toSorted((a,b)=>b.jobsMentioning-a.jobsMentioning).slice(0,10);

  return {
    generatedAt:new Date(now).toISOString(),periodDays:30,metrics,daily,
    applicationOutcomes:applicationOutcomeAnalytics(),
    topSearches:topSearches.map(row=>({label:row.label,count:Number(row.count)})),
    topSearchCategories,activeCategories,nicheJobs,risingCategories,newEmployers,skillSignals,
    matchingCalibration,recommendationEngagement,
    outlookNote:'These trends describe postings captured by your enabled sources in this local Maxer workspace. They are not national labor-market forecasts. Long-term outlooks require a separately configured and dated source such as official occupational projections.'
  };
}
