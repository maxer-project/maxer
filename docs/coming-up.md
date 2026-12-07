# Coming Up planner

Coming Up is a local overview of dated work already recorded in Maxer. It combines application follow-up dates, scheduled interview rounds, offer response deadlines, incomplete progress-goal deadlines, and user-scheduled events. It also exposes incomplete tasks from saved career plans so they can be put on the calendar.

## Existing information

Application follow-up dates continue to use the application workflow and its existing worker notifications. Interview dates come from the interview-preparation rounds attached to each application. Offer response deadlines come from the offer evaluation record; they are reference dates and do not send an employer response. Progress goals use their existing period boundaries and reminder configuration.

Coming Up does not create parallel copies of those records. Changes to interview rounds, offer terms, application follow-ups, or progress goals remain in their existing feature. The cross-application [Interview Workspace](interview-workspace.md) provides a consolidated view of open application preparation and upcoming interview rounds.

## Schedule career tasks and personal events

The planner can schedule an incomplete task from a saved career plan, or create a personal event or standalone learning task. Scheduled career tasks remain linked to the saved occupation and task ID. Completing or reopening one also updates the original career plan. Removing a scheduled task removes its calendar entry but does not erase the career plan or its completion history.

Planner records are stored in the local workspace database, scoped to the workspace owner, included in workspace JSON export, and removed by workspace deletion. They are protected by Maxer's database-at-rest encryption when that setting is enabled. They do not contain Vault credentials or reusable screening answers.

## Notifications and calendar export

The worker checks scheduled planner entries using the existing Maxer notification queue. A due item is notified once for its current scheduled time; rescheduling it makes it eligible for a new notification. Interview reminders are issued within 24 hours of a scheduled round, and offer-deadline reminders within 48 hours. Dedupe keys prevent repeated notifications when the worker polls. Application follow-up and progress check-in reminders retain their existing settings and dispatch behavior.

Use **Export .ics** to download an iCalendar file containing active dated items. All exported date-times are UTC. The export includes event descriptions, which may contain details you entered for an interview or personal task. Importing the file into another calendar is a user action; Maxer does not send invitations, enable cloud sync, or prove that the external calendar accepted the import.
