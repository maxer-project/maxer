# Job decisions

The Jobs-only Decision Workspace at `/job-decisions` is the review and shortlisting area for active and previously hidden postings. It reuses the existing job match and Job Decision Brief; it does not calculate a second fit score.

## Review the queue

Open **Decisions** from the workspace navigation or the Jobs page. The queue starts with all postings ordered by decision priority, then the existing match score and last-seen date. Change the sort to compare match scores, posting dates, recently seen postings, or employers alphabetically.

Filter by jobs to review, interested, apply next, revisit, passed, or tracked. Search matches the role title, employer, and location. The overview counts also act as shortcuts into their corresponding queue filters.

Select a posting to review its current Job Decision Brief, including existing qualification evidence, compensation context, practical terms, and listing/extraction quality. These are saved match and parser signals, not a guarantee of employer legitimacy or listing accuracy. Confirm important details against the employer's original posting. Missing values remain unavailable; they are not inferred.

## Record a decision

- **Interested** keeps the posting in the saved-job queue.
- **Apply next** creates or reuses an application tracker and links the job to the Applications workspace. It does not open an employer form, autofill it, or submit an application.
- **Revisit** keeps the posting visible for another review.
- **Pass** asks for confirmation, hides the posting from ordinary job search, and keeps it in this decision workspace and its history.

A reason is optional and limited to 500 characters. Every decision is appended to local decision history, so a new choice does not erase the reason for an earlier shortlist or pass. The workspace also reads older saved, hidden, seen, and applied dispositions.

## Compare jobs

Select up to four postings with the comparison checkboxes. The comparison includes the existing match score, compensation, location, work arrangement, employment type, listing status, decision, application tracker, and last verification time. Missing pay or match values are shown as unavailable rather than inferred. The comparison does not generate a second fit score.

Job decisions and their history are included in workspace JSON export and removed by **Delete workspace data**. They remain local to the Maxer workspace and are not federated to other cluster nodes.
