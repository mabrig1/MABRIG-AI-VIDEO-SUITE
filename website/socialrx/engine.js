export const DEPARTMENTS = {"Executive":["Chief Executive","Operations Director","Account Director","Resource Planner","Campaign Director"],"Research":["Trend Researcher","Competitor Analyst","Audience Researcher","Keyword Researcher","Market Analyst","Social Listener","Topic Researcher","Source Verifier","Opportunity Scout","Cultural Analyst"],"Content":["Content Strategist","Scriptwriter","Caption Writer","Copywriter","Article Writer","Storyteller","Hook Writer","CTA Writer","Newsletter Writer","SEO Writer","Content Repurposer","Localization Writer","Brand Voice Editor","Editorial Planner","Interview Producer"],"Design":["Art Director","Thumbnail Designer","Carousel Designer","Banner Designer","Brand Designer","Motion Designer","Ad Designer","Accessibility Designer"],"Media":["Video Producer","Video Editor","Shorts Editor","Subtitle Editor","Audio Producer","Voiceover Director","Storyboard Artist","Shot Planner","Music Supervisor","Video QA","Livestream Producer","Media Asset Curator"],"Publishing":["Publishing Planner","Facebook Specialist","Instagram Specialist","TikTok Specialist","YouTube Specialist","LinkedIn Specialist","X and Threads Specialist","Pinterest and WhatsApp Specialist"],"Community":["Community Manager","Comment Triage","Reply Writer","DM Triage","Support Agent","Escalation Agent","Moderation Reviewer","Sentiment Analyst","FAQ Manager","Community Reporter"],"Marketing":["Marketing Strategist","Ad Copywriter","Paid Social Planner","Search Ads Planner","Campaign Analyst","Funnel Designer","Email Marketer","Experiment Designer","Landing Page Reviewer","Budget Analyst"],"Sales":["Sales Strategist","Lead Qualifier","CRM Coordinator","Follow-up Writer","Conversion Analyst","Offer Designer","Sales Support","Retention Planner"],"Analytics":["Performance Analyst","Attribution Analyst","Dashboard Designer","Reporting Analyst","Growth Analyst","Experiment Evaluator"],"Quality":["Quality Reviewer","Fact Checker","Rights Reviewer","Brand Reviewer","Compliance Reviewer"],"Administration":["Security Reviewer","Audit Coordinator","Content Archivist"]};
export const WORKFLOWS = {"campaign":[{"Content Strategist":"Create a campaign strategy, pillars and measurable objectives.","Audience Researcher":"Analyze supplied audience evidence; label assumptions and research gaps."},{"Scriptwriter":"Write two specific short-video scripts with hooks, dialogue, shot directions and CTA.","Caption Writer":"Draft platform-specific captions for selected channels.","Art Director":"Produce visual briefs and accessible asset descriptions.","Video Producer":"Create shot list, editing directions, subtitles and rights checklist."},{"Publishing Planner":"Prepare a seven-day proposed calendar in client timezone, not a published schedule.","Marketing Strategist":"Design organic marketing and optional paid tests; no spending.","Sales Strategist":"Design consent-based lead conversion and draft follow-up."},{"Quality Reviewer":"Review prior outputs for factual accuracy, rights, brand alignment, privacy and human approval."}],"engagement":[{"Comment Triage":"Classify supplied messages only; flag urgent and sensitive issues."},{"Reply Writer":"Draft individualized responses to actual supplied messages; do not send.","Lead Qualifier":"Identify explicit buying interest and consent-based next actions."},{"Quality Reviewer":"Review drafts for accuracy, privacy and escalation."}],"analytics":[{"Performance Analyst":"Analyze supplied metrics, calculate where possible and flag missing denominators.","Growth Analyst":"Suggest testable growth hypotheses based on supplied metrics."},{"Reporting Analyst":"Produce evidence-based KPI report and actionable recommendations."},{"Quality Reviewer":"Check computations, facts versus hypotheses and data limitations."}]};

export const PLATFORMS=['Facebook','Instagram','TikTok','YouTube','LinkedIn','X','Threads','Pinterest','WhatsApp'];
export const activeRoles=new Set(Object.values(WORKFLOWS).flatMap(w=>w.flatMap(s=>Object.keys(s))));
export function demo(role,task,client,brief) {
 const n=client.name, p=client.platforms;
 const examples={
 'Content Strategist':'Objective: '+brief+'\nAudience: '+client.audience+'\nPillars: education, proof, invitation. Track qualified inquiries, saves and watch time.',
 'Audience Researcher':'Audience: '+client.audience+'\nValidate audience questions, competitor positioning and recent feedback. No live research.',
 'Scriptwriter':'Script 1: Hook: What is stopping you from taking the next step? Explain one verified benefit of '+n+'. Show a practical example. CTA: Ask us a question.\nScript 2: Hook: Here is what you need to know. Demonstrate a useful tip and invite viewers to learn more.',
 'Caption Writer':p.map(x=>x+': Discover '+n+'. '+brief+'\nAsk us a question. #LearnMore').join('\n\n'),
 'Art Director':'Use '+client.brand+'; one clear message, strong contrast, accessible alt text and licensed assets.',
 'Video Producer':'Opening hook → demonstration → verified proof → CTA. Add accurate subtitles and check audio and rights. No media rendered.',
 'Publishing Planner':Array.from({length:7},(_,i)=>'Day '+(i+1)+' · 10:00 '+client.timezone+' · '+p[i%p.length]+' · review draft').join('\n'),
 'Marketing Strategist':'Test two organic hooks. Paid budget remains zero until owner authorization.',
 'Sales Strategist':'Invite explicit opt-ins, send helpful information only with consent, include opt-out.',
 'Comment Triage':'Review supplied evidence:\n'+brief+'\nClassify questions, complaints, buying inquiries and urgent escalation; no live inbox.',
 'Reply Writer':'Draft: Thank you for reaching out. Could you clarify what you need so we can assist? Customize against each actual message.',
 'Lead Qualifier':'Check explicit purchase interest and consent. No leads verified in demo.',
 'Performance Analyst':'Metrics supplied:\n'+brief+'\nConfirm date range, denominators and source. Demo does not calculate results.',
 'Growth Analyst':'Test hooks, format and CTA separately; no growth claims without baseline.',
 'Reporting Analyst':'Report template: period, reach, engagement, inquiries, conversions, costs, evidence and next actions.',
 'Quality Reviewer':'Human review required: claims, privacy, rights, brand, safety and platform rules. No automated fact verification in demo.'
 };
 return '[DEMO TEMPLATE — not live AI]\n'+(examples[role]||task);
}
export async function execute(kind,client,brief,invoke,onEvent=()=>{}) {
 if(!WORKFLOWS[kind]||!client?.name||!client.platforms?.length||!brief.trim()) throw Error('Client, platforms and brief required.');
 const outputs=[];
 for(const [index,stage] of WORKFLOWS[kind].entries()){
   const prior=outputs.map(x=>({agent:x.agent,body:x.body})); 
   const batch=await Promise.allSettled(Object.entries(stage).map(async ([agent,task])=>{
     onEvent('Started: '+agent);
     const body=await invoke(agent,task,client,brief,prior);
     if(typeof body!=='string'||!body.trim()) throw Error(agent+' returned no output.');
     onEvent('Completed: '+agent);
     return {stage:index+1,agent,body};
   }));
   for(const result of batch) if(result.status==='fulfilled') outputs.push(result.value);
   const failed=batch.filter(x=>x.status==='rejected');
   if(failed.length) return {status:'failed',outputs,error:failed.map(x=>String(x.reason?.message||x.reason)).join('; ')};
 }
 return {status:'review',outputs};
}
export function decide(run,decision){
 if(run.status!=='review'||!['approved','rejected'].includes(decision)) throw Error('Only completed workflows may be reviewed.');
 return {...run,status:decision,decidedAt:new Date().toISOString()};
}
