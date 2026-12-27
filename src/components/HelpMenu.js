import React, { useState } from 'react';

// Help for features that are switched on per marae only appears where the feature is on.
const EVENTS_HELP_ON = process.env.REACT_APP_CALENDAR_EVENTS === 'on';
const REPEAT_HELP_ON = process.env.REACT_APP_REPEAT_MEETINGS === 'on';
const SCHEDULE_NO_DONE_HELP = process.env.REACT_APP_SCHEDULE_NO_DONE === 'on';
const TASK_CYCLE_HELP = process.env.REACT_APP_TASK_CYCLE === 'on';
const TASK_PROOF_HELP = process.env.REACT_APP_TASK_COMPLETE_PROOF === 'on';
const KEY_AUDIT_HELP = process.env.REACT_APP_KEY_AUDIT === 'on';
const NON_ASSETS_HELP = process.env.REACT_APP_NON_ASSETS === 'on';
const BOARD_NEXT_DUE_HELP = process.env.REACT_APP_BOARD_COMPLIANCE_NEXT_DUE === 'on';
const SCREEN_LABEL_HELP = process.env.REACT_APP_COMPLIANCE_LABEL || 'Compliance';
const GOALS_BY_YEAR_HELP = process.env.REACT_APP_GOALS_BY_YEAR === 'on';
const BOARD_EXPORT_HELP = process.env.REACT_APP_BOARD_REPORT_EXPORT === 'on';
const MINUTES_READER_HELP = process.env.REACT_APP_MINUTES_READER === 'on';
const GRANT_CHECKLIST_HELP = process.env.REACT_APP_GRANT_CHECKLIST === 'on';
// The Compliance screen can have another name on a marae (for example Maintenance Schedule).
const MAINTENANCE_HELP_ON = SCHEDULE_NO_DONE_HELP || TASK_CYCLE_HELP || TASK_PROOF_HELP || KEY_AUDIT_HELP || NON_ASSETS_HELP || BOARD_NEXT_DUE_HELP || SCREEN_LABEL_HELP !== 'Compliance';

const HELP_TOPICS = {
  trustee: [
    {
      category: 'Asset Lifecycle',
      icon: '🏗️',
      items: [
        { q: 'What is the Asset Lifecycle Module?', a: 'Track all marae assets — buildings, vehicles, equipment — including purchase date, expected lifespan, replacement cost, and current condition.' },
        { q: 'How to add an asset:', a: [
          { items: [
            'Go to Assets in the main navigation.',
            'Click "Add Asset".',
            'Enter the asset name, purchase date, lifespan (years), replacement cost, and condition.',
            'Save — it will appear in your asset list and Board View insights.',
          ]},
        ] },
        { q: 'What are the condition ratings?', a: [
          { items: [
            'Excellent — like new, no concerns.',
            'Good — asset is functioning well.',
            'Fair — showing wear, monitor closely.',
            'Poor — needs attention or replacement planning.',
            'Critical — needs urgent attention; counted alongside Poor wherever MaraeHub flags assets needing attention (e.g. Board View, the Assets tab summary).',
          ]},
        ] },
        { q: 'What does Board View show for assets?', a: 'Assets nearing end of life or in poor condition will surface automatically in Board View so trustees are aware without having to check manually.' },
        { q: 'How do I plan for asset replacement?', a: 'Use the replacement cost field to plan your budget. MaraeHub will flag assets approaching their expected replacement date.' },
      ]
    },
    {
      category: 'Assets',
      icon: '🏗️',
      items: [
        { q: 'How do I add a service reminder?', a: 'Go to the Assets tab, find the asset you want to set a reminder for, and click the "🔔 Reminders" button. Click "+ Add Reminder", enter the service type, due date, and how often it repeats (monthly, annually, etc).' },
        { q: 'What does "Mark as Serviced" do?', a: 'When a reminder is overdue, you can click "Mark as Serviced" to confirm the service was done. If the reminder is recurring (e.g. annual), it will automatically set the next due date forward by the correct interval. If a Compliance item has been linked to this reminder, marking it serviced also updates that compliance item — recording it as checked and advancing its own due date, using its own renewal schedule.' },
        { q: 'I deleted a document by mistake. Can I get it back?', a: 'Yes. In the Document Library, click "Recently deleted". A deleted document is kept for 30 days, and you can press Restore to put it back exactly as it was. After 30 days it is removed for good. You can also choose "Delete forever" if you are sure. Only trustees can delete or restore documents.' },
        { q: 'Can I attach a document to an asset?', a: 'Yes — when adding or editing an asset, use "Link to Existing Document" to connect it to a warranty, manual, or purchase invoice already saved in your Document Library, instead of that evidence having nowhere to live. Once linked, the asset shows a "📄 Evidence" badge, and the document itself shows how many assets (and compliance items) it is evidence for back in the Documents list.' },
      ]
    },
    {
      category: 'Workflow Suggestions',
      icon: '⚙️',
      items: [
        { q: 'What are Workflow Suggestions?', a: 'When a service reminder, compliance item, or risk matches an existing workflow template, MaraeHub shows a "⚙️ Start Workflow →" button right next to it — on Board View, Assets, Compliance, and Risk Register. One click starts the workflow, with all of its tasks created immediately. This saves you from creating the tasks by hand, but it always waits for that one click — MaraeHub never starts a workflow on its own without a trustee choosing to.' },
        { q: 'How does the system know which workflow to suggest?', a: 'MaraeHub matches the name of the service reminder to the most relevant workflow template. For example, a reminder called "Heat Pump Service" surfaces the Heat Pump Service workflow template. The match is based on the reminder type — so the more specific and consistent your reminder names are, the better the system can find the right template. If no close match exists, no suggestion appears and the reminder continues to show as normal, with no workflow option.' },
        { q: 'Where will I see a workflow once I have started it?', a: 'It appears in the Active Workflows section of the Workflows tab, with a progress bar and the first incomplete task highlighted. All of its tasks also appear on the Task Board, labelled with the workflow name. A note on the workflow card shows which service reminder it was started from, so you can always trace it back to its origin.' },
      ]
    },
    {
      category: 'Board View Insights',
      icon: '📈',
      items: [
        { q: 'What is the Workflow Activity panel in Board View?', a: 'Board View includes a Workflow Activity section that gives trustees a quick read on how workflows are tracking across the marae. It shows the number of currently active workflows and how many workflows were completed this month — useful for seeing whether your committee is keeping on top of recurring processes without having to open the Workflows tab.' },
        { q: 'What alerts appear in the Workflow Activity section?', a: [
          { text: 'Two types of alerts appear automatically.' },
          { items: [
            'If a workflow has had no progress in 14 or more days — meaning none of its tasks have been completed — Board View will flag it as stalled so a trustee can follow up.',
            'If a booking income record has been created automatically but the hire fee has not yet been entered (it still shows as $0), an alert will appear reminding trustees to open that Finance record and enter the agreed amount.',
          ]},
          { text: 'Both alerts clear automatically once the issue is resolved.' },
        ] },
        { q: 'What is the Workload by Trustee section?', a: [
          { text: 'It shows how many open items each trustee currently carries, pulled together from Compliance, Tasks, Risk Register, Service Reminders, Minutes (meeting actions), and Goals — the modules that record who is responsible for something. Trustees are ranked by open item count, highest first, with an overdue count shown alongside where relevant.' },
          { text: 'It exists to make silent overload visible — so if one trustee is quietly carrying most of the compliance calendar, the board can see that and rebalance before it leads to burnout or someone stepping down.' },
          { text: 'It matches names by comparing each item\'s recorded responsible person against trustees\' full names, so it depends on names being entered consistently. Items with no one assigned are not counted here — those already show as "No owner assigned" in their own module.' },
        ] },
      ]
    },
    {
      category: 'Bookings',
      icon: '📅',
      items: [
        { q: 'Can people see which dates are already taken when they request a booking?', a: 'Yes. When someone is choosing dates, the dates already booked or blocked are shown to them so they can pick a free day. They see only the dates, never who booked them. If the dates chosen clash, they are asked to pick different ones.' },
        { q: 'What kinds of event can people request?', a: 'The request form includes Hura Kōhatu, Whānau Gathering and Noho Marae / Noho Wānanga as well as the usual options, and people can add an organisation name if they are booking for a group.' },
        { q: 'Can someone change or cancel their own booking request?', a: 'Yes, from My Bookings. While a request is still pending they can edit it or cancel it themselves. Once it is approved they can still edit it if the event is in the future, but it goes back to pending so the trustees can approve the change, and to cancel they send the trustees a cancellation request. Trustees then decline or delete the booking. Declined bookings and events that have finished can only be viewed.' },
        { q: 'Can trustees edit an existing booking?', a: 'Yes. In the Bookings tab, click "✏️ Edit" on any booking. You can change the occasion, organisation, contact name, phone and email, dates, guests, overnight, facilities and notes, which is handy for filling in new fields on older bookings. The booking keeps its status (approved stays approved) and nobody has to re-approve. If you change the dates, MaraeHub checks they do not clash with another approved booking or a blocked date.' },
        { q: 'How do I approve a booking?', a: 'Go to the Bookings tab. You will see all pending requests. Click the green "Approve" button to confirm a booking, or the red "Decline" button to reject it. The community member will need to check back to see the status.' },
        { q: 'How do I block dates so no one can book?', a: 'Go to the Calendar tab and click "Block Dates" in the top right. Enter the dates and a reason (e.g. Maintenance, Private event). Blocked dates show in red on the calendar and prevent community members from booking those days.' },
        { q: 'Can I see all upcoming bookings?', a: 'Yes — go to the Calendar tab to see a visual overview of all approved bookings and blocked dates. You can also go to the Bookings tab and filter by status (pending, approved, declined). Under the calendar, the list "On the calendar" shows everything for the month you are looking at in date order: bookings, blocked dates, meetings and events.' },
        { q: 'How do I complete the exit checklist?', a: 'After a booking, go to the Bookings tab, find the relevant booking, and click "Checklist". Tick off each item — cleaning, securing the building, returning keys, etc — and submit. This creates an accountability record for the marae and confirms the hirers met their obligations.' },
        { q: 'How do I view feedback ratings?', a: 'After a booking, community members can submit star ratings and comments. Go to the Bookings tab and click on a completed booking to see any feedback received. An overall summary of ratings across all bookings is also shown on the main Dashboard under Community Feedback Reports.' },
      ]
    },
    {
      category: 'Calendar (trustees)',
      icon: '🗓️',
      items: [
        { q: 'What is the list under the calendar?', a: [
          { text: 'Under the calendar you will see a list headed "On the calendar in" the month you are viewing. Use the arrows to change month and the list changes with it.' },
          { header: 'It shows, in date order:', items: [
            'Approved bookings',
            'Blocked dates',
            'Meetings',
            'Events you have added',
          ]},
          { text: 'It does not show tasks, projects or grants. Those still show as dots on the calendar days. Click "Hide list" if you only want the calendar, and "Show list" to bring it back.' },
        ] },
        { q: 'How do I see maintenance that is due?', a: [
          { text: 'Under the calendar, click "Maintenance due" next to "On the calendar". It lists the asset service reminders that fall due in the month you are viewing.' },
          { text: 'The names come from the reminders you set up on the Assets tab. If nothing is due that month it will say so. A past date that is still listed means the reminder has not been marked as serviced yet.' },
        ] },
        ...(EVENTS_HELP_ON ? [
          { q: 'How do I add an event to the calendar?', a: [
            { text: 'Click "+ Add Event" at the top of the Calendar tab. Only trustees can add events.' },
            { header: 'Fill in:', items: [
              'A title',
              'The date, and the last day if it runs over several days',
              'A note (optional)',
              'Repeat (optional) — repeats the event on later dates, up to 12 times in total',
            ]},
            { text: 'Click "Add Event" to save. Events show on the calendar and in the "On the calendar" list.' },
          ] },
          { q: 'How do I change an event I added?', a: [
            { text: 'Click the day, find the event, and click "Edit". For an event that repeats, choose "This date only" to change just that day, or "All … dates in the series" to change every date at once.' },
          ] },
        ] : []),
      ]
    },
    {
      category: 'Charter Generator',
      icon: '📜',
      items: [
        { q: 'What is the Charter Generator?', a: 'A guided fill-in-the-blanks tool based on the real official Marae Charter/Constitution template (Marae Kete / Western Bay of Plenty District Council), for marae that don\'t already have their own.' },
        { q: 'How do I use it?', a: [
          { items: [
            'Go to Documents and select the Governance filter.',
            'Click "📝 Fill Out Charter Template".',
            'Fill in your marae, hapū, and iwi name, your address, legal description, and block name.',
            'Fill in the 5 governance settings — number of trustees, trustee term length, meeting frequency, quorum percentage, and consecutive missed meetings before deemed resigned.',
            'Click Generate, then use your browser\'s Print dialog to save it as a PDF.',
          ]},
        ] },
        { q: 'What if our marae already has a real, signed Charter?', a: 'Use "+ Upload Document" instead. Fill Out is for marae starting from scratch who want a real, credible template to work from — it is not a replacement for an existing signed document.' },
        { q: 'Can we customise the governance rules?', a: 'The 5 governance settings are genuine points of legitimate variation between marae. Disqualification criteria and the Charter\'s core legal structure stay fixed, to protect the document\'s legal soundness.' },
        { q: 'How do I edit our Charter after generating it?', a: [
          { text: 'Go to Documents, find your "Marae Charter" row (Governance filter), and click the ✏️ Edit button on that row.' },
          { text: 'The form reopens pre-filled with everything you entered last time — nothing to retype from scratch.' },
          { text: 'Change whatever needs updating and click Generate again. This saves your changes and reopens the print-ready version, ready to save as a PDF.' },
        ] },
        { q: 'Does editing create a duplicate Charter document?', a: 'No. There is only ever one "Marae Charter" row in Documents — editing updates that same row\'s saved details rather than creating a new one, so your Documents list stays clean.' },
      ]
    },
    {
      category: 'Compliance Tracker',
      icon: '✅',
      items: [
        { q: 'What does the Compliance Tracker do?', a: [
          { text: 'The Compliance Tracker helps your marae stay on top of all legal and operational obligations in one place — so you never miss a renewal, inspection, or review deadline.' },
          { header: 'You can track:', items: [
            'Building Warrants of Fitness',
            'Insurance renewals',
            'Trustee term limits',
            'Health & Safety obligations',
            'Civil Defence emergency plans',
            'Log any incidents that occur at marae events',
          ]},
        ] },
        { q: 'How do I add a compliance item?', a: [
          { text: 'Go to the Compliance tab in the main navigation and click "Add Item".' },
          { items: [
            'Select the type of compliance item (e.g. Building, Insurance, Trustee, Health & Safety)',
            'Enter the due date, responsible person, and any notes',
            'You can also upload a supporting document such as a WOF certificate',
          ]},
          { text: 'Save — the item will appear in your compliance list sorted by urgency.' },
        ] },
        { q: 'What do the traffic light colours mean?', a: [
          { items: [
            'Green (Compliant) — no action needed, the item is up to date.',
            'Orange (Due Soon) — the item is due within 30 days, review it soon.',
            'Red (Overdue) — the item is past its due date and requires immediate attention.',
          ]},
        ] },
        { q: 'How do I log an incident?', a: [
          { text: 'Go to the Compliance tab and click the "Incident Register" section, then "+ Log Incident".' },
          { header: 'Enter:', items: [
            'The date',
            'A title',
            'Description',
            'Location',
            'Severity level (Minor, Moderate, Serious, Critical)',
            'People involved',
            'Any action taken',
          ]},
          { text: 'You can upload a supporting document and set a follow-up date.' },
          { text: 'Once resolved, click "Resolve" to close the incident.' },
        ] },
        { q: 'What is the Incident Archive?', a: 'Once you have more than 50 resolved incidents, older ones are automatically moved to a collapsible archive below the incident list. Active (unresolved) incidents and the 50 most recent resolved incidents are always shown in the main view. Click "📦 Resolved Incident Archive" to expand and view older records — you can still open any archived incident to view its full details.' },
        { q: 'Does it connect to the Board View?', a: 'Yes. Overdue and due-soon compliance items automatically appear as red alerts in the Board View Smart Insights panel. Trustees see a summary at the start of every meeting without needing to open the Compliance tab separately.' },
        { q: 'What is the "Create Risk" suggestion I sometimes see on an overdue item?', a: 'If an Emergency Preparedness item is overdue, MaraeHub may show a prompt suggesting you log it as a risk in the Risk Register, so the same information does not need entering twice. Click "Create Risk" to open the Risk Register with a new risk already started from that item, or "Not now" to dismiss it. Once dismissed, it will not reappear on that item for at least 7 days, and it will not reappear at all once a risk has actually been created from it.' },
        { q: 'What is "Link to Asset Service Reminder"?', a: SCHEDULE_NO_DONE_HELP ? 'If a compliance item is really the same real-world obligation as one of your asset service reminders — for example, an annual fire extinguisher service tracked as both an Asset reminder and a Compliance item — you can link them together instead of tracking the same task twice. Once linked, marking the service done on the Assets tab (Mark as Serviced) automatically updates the other, each using its own renewal schedule.' : 'If a compliance item is really the same real-world obligation as one of your asset service reminders — for example, an annual fire extinguisher service tracked as both an Asset reminder and a Compliance item — you can link them together instead of tracking the same task twice. Once linked, marking either one done (Mark Done here, or Mark as Serviced on the Assets tab) automatically updates the other, each using its own renewal schedule.' },
        { q: 'What is "Link to Existing Document"?', a: 'Instead of uploading a fresh copy of a supporting document every time, you can link a compliance item to a document already saved in your Document Library — useful when one document (like a full Emergency Preparedness Plan) is genuinely evidence for more than one compliance item. This is separate from the regular "Document" upload field above it — you can use either, or both, depending on whether the evidence already exists in your Document Library.' },
        { q: 'What is "Link to Existing Expense"?', a: 'If a compliance renewal has a real cost behind it — a fire extinguisher servicing invoice, a BWOF inspection fee — you can link the compliance item to the actual expense already recorded in Finance, instead of the two living as separate, disconnected records. Once linked, the item shows a "💰 Cost" badge with the real amount, and the expense itself shows a matching "🆘 Linked" badge back to the compliance item in Finance — so either screen tells you the full picture, not just half of it.' },
        { q: 'What is the "Ask a question" box?', a: [
          { text: TASK_CYCLE_HELP ? 'On the ' + SCREEN_LABEL_HELP + ' page, press the "Ask a question" button under the first line. A box opens. Type a question in everyday words (up to 500 characters), for example whether you need a written evacuation procedure, and press Ask.' : 'On the Compliance screen, type a question in everyday words (up to 500 characters), for example whether you need a written evacuation procedure, and press Ask.' },
          { items: [
            'The answer is drawn only from your own items and the sources recorded for them. If there is no source, it says so.',
            'It is a draft for the trustees to decide. It is not legal advice.',
            'It uses AI, so it only works where your administrator has turned AI features on, and it asks for your OK the first time.',
            TASK_CYCLE_HELP ? 'Press Close to put the box away. The button only shows where your administrator has turned AI features on.' : 'Press Hide to fold the box away. MaraeHub remembers your choice on that device.',
          ]},
        ] },
        { q: 'What is the "Questions for your marae" box?', a: [
          { text: 'Some items only apply to some marae, for example if the marae has employees, supplies drinking water, or is a registered charity. The box asks those questions in everyday words, and one answer covers every item that depends on it. It is at the bottom of the Our Marae page, folded away. Press Show to answer. The Compliance screen only shows a link to it while any questions are still open, and the box disappears once they are all answered.' },
          { items: [
            'Each question has a "Why we ask" line and a "How to find out" line.',
            'Click the answer that fits your marae. If you answer No, give a short reason for the next trustee.',
            'If you do not know yet, leave it. The report will say it is not yet answered.',
          ]},
          { text: 'Your answers are the marae\'s own assessment. They are not legal advice.' },
        ] },
        { q: 'What does "Yes, this applies to us" do?', a: 'Some items show a short question with a "Yes, this applies to us" link. Clicking it records that the item applies to your marae, so it joins your to-do list. You can answer from the item or from the "Questions for your marae" box on Our Marae.' },
        { q: 'What is "What to do next"?', a: SCHEDULE_NO_DONE_HELP ? 'Once you have answered the questions, a "What to do next" box lists the first items that apply to your marae and have not been checked yet. Open one and do the check. Then complete its task on the Task Board and add proof.' : 'Once you have answered the questions, a "What to do next" box lists the first items that apply to your marae and have not been checked yet. Open one, do the check, then click ✓ Done and add evidence.' },
        { q: 'How do I mark an item as not applicable?', a: [
          { text: 'Click "Mark as not applicable to us…" on the item. Write a few words on why not, then Save.' },
          { items: [
            'The item is not deleted. It moves to the "Not applicable to us" section with your reason and the date, and you can put it back at any time.',
            'Items marked not applicable are left out of the counts and lists.',
            'Safety items such as the first aid kit and the H&S policy show a warning. Most marae with a building need them, so only use it if the marae has no building or the item cannot apply.',
          ]},
        ] },
        { q: 'Who can access the Compliance Tracker?', a: 'Trustees only. The community role cannot access this module. This is intentional — marae are PCBUs under the Health and Safety at Work Act 2015 and trustees have personal legal liability for compliance. The tracker protects trustees by keeping a digital record of all obligations and actions taken.' },
      ]
    },
    ...(MAINTENANCE_HELP_ON ? [{
      category: 'Maintenance Schedule: how it works',
      icon: '🔧',
      items: [
        ...(SCREEN_LABEL_HELP !== 'Compliance' ? [
          { q: 'Why is the Compliance screen called ' + SCREEN_LABEL_HELP + '?', a: 'On this marae the Compliance screen is called “' + SCREEN_LABEL_HELP + '”. Anywhere help says Compliance, it means that screen.' },
        ] : []),
        ...(SCHEDULE_NO_DONE_HELP ? [
          { q: 'Where did the ✓ Done button go?', a: [
            { text: 'Work is finished on the Task Board, not on the schedule itself, so there is one place to do it.' },
            { text: TASK_CYCLE_HELP
              ? 'When an item is coming due or overdue, a task for it appears on the Task Board. Complete that task there. MaraeHub records it in the item’s History, sets Last done to today and, if the item repeats, moves Next due forward by its repeat interval.'
              : 'When an item is coming due or overdue, a task for it appears on the Task Board. Complete that task there.' },
            { text: 'To record work that was done earlier, open the item’s History and add a past record.' },
          ] },
        ] : []),
        ...(TASK_CYCLE_HELP ? [
          { q: 'Where is “How this works”?', a: 'At the top of this screen there is a grey bar called “How this works”. It is closed to start with. Click it to read a short explanation, or click the small ? beside the screen name to open and close it. MaraeHub remembers whether you left it open, on that device.' },
        ] : []),
        ...(TASK_PROOF_HELP ? [
          { q: 'What is “Add proof?”', a: 'After you complete a compliance or maintenance task on the Task Board, a box asks “Done. Add proof?”. A photo, contractor report or certificate is kept with that record, so it is easy to find later. You can press Skip and add proof later from the item’s History.' },
        ] : []),
        ...(KEY_AUDIT_HELP ? [
          { q: 'What is the key items audit?', a: [
            { text: 'A quick check that the important things are being done on time and have proof.' },
            { header: 'How to use it:', items: [
              'Edit an item and tick “Key item” for the important things, for example the building warrant of fitness, fire extinguishers, alarms and evacuation routes.',
              'Click “✔ Key items audit” at the top of the schedule.',
              'The list shows each Key item with its Last done, Next due and whether it has proof. Anything overdue, with no date, or with no proof on file is at the top.',
              'Choose All good or Issues found, add a note if you like, and press “Record audit”. It keeps who checked, the result and the note.',
            ]},
          ] },
        ] : []),
        ...(NON_ASSETS_HELP ? [
          { q: 'What are Assets and Services?', a: [
            { text: 'The Assets page is called “Assets and Services”. Checks and services that are not a physical asset go under the Services tab.' },
            { text: 'Each asset row shows Last serviced and Next due, and an “Add proof” button that opens that asset’s Documents tab.' },
          ] },
        ] : []),
        ...(TASK_CYCLE_HELP ? [
          { q: 'Why can’t I type the service dates on an asset?', a: 'If an asset’s service is linked to a schedule item, Last serviced and Next due are set from that item and shown on the asset. To change them, change the schedule item or complete its task. Dates can be typed on the asset only when it has no linked schedule item.' },
        ] : []),
        ...(BOARD_NEXT_DUE_HELP ? [
          { q: 'What is “Coming up” on the Board View?', a: 'It lists the next three schedule items that fall due, with the due date and when each was last done (or “nothing recorded yet”). “See what was done and when” opens the history.' },
        ] : []),
      ]
    }] : []),
    {
      category: 'Contacts',
      icon: '👥',
      items: [
        { q: 'Can I mark someone in Contacts as vulnerable or needing help in an emergency?', a: 'No, deliberately. Use Emergency Plan → Welfare Check instead. It is a separate list that only trustees can see, it needs consent, and it keeps medical details out. You can pick a person from Contacts to fill in their name and phone, and nothing is added to their Contacts record.' },
        { q: 'How do I add a new trustee or community member?', a: [
          { text: 'Go to the Contacts tab and click "+ Add User".' },
          { header: 'Enter:', items: [
            'Their full name',
            'Email address',
            'A temporary password',
            'Choose their role — Trustee or Community Member',
          ]},
          { text: 'They can log in straight away with those details.' },
          { text: 'You can change their role at any time using the "Make Trustee" or "Make Community" buttons on their row.' },
        ] },
        { q: 'How do I add a contractor?', a: [
          { text: 'Go to the Contacts tab and click "+ Add Contractor" (visible when the "All" or "Contractors" filter is selected).' },
          { header: 'Fill in:', items: [
            'Their name',
            'Trade (Plumber, Electrician, Builder, etc)',
            'Company',
            'Phone',
            'Email',
            'Address',
            'Any notes such as rates or availability',
          ]},
          { text: 'Use the Preferred toggle to mark them as your go-to for that trade.' },
        ] },
        { q: 'How do I mark a contractor as preferred?', a: 'On any contractor card in the Contacts tab, click the ☆ star icon in the top-right corner to toggle their preferred status on or off. Preferred contractors display a ⭐ Preferred badge on their card. You can also set this when adding or editing a contractor using the toggle switch in the form.' },
      ]
    },
    {
      category: 'Data & Security',
      icon: '🔐',
      items: [
        { q: "Where is our marae's data stored, and what technology does MaraeHub use?", a: [
          { text: 'MaraeHub is built on a set of trusted, industry-standard platforms:' },
          { items: [
            "Supabase — securely stores your marae's data (built on PostgreSQL, a widely-used, proven database system)",
            'Vercel — hosts and delivers the MaraeHub application itself',
            'Xero (optional) — if you choose to connect it, syncs your real accounting data directly into Finance',
            'Google Calendar (optional, personal) — if you choose to connect your own Google account, lets you add individual hui dates to your own calendar. This is a personal connection per trustee, not marae-wide, and nothing is shared between trustees\' calendars',
            'Anthropic (Claude) — only if your marae\'s administrator turns AI features on. It powers Draft with AI in Minutes, Draft Application (AI) in Grants, the four AI reports on Board View, and the "Ask a question" box on the Compliance screen. It may process information outside New Zealand. The text or summary of your records for that feature is sent when a trustee clicks the button, and the draft is never saved to your records until a trustee reviews it',
          ]},
          { text: "Your marae's records — compliance items, finance, risk register, minutes, and more — live in their own separate database, never mixed with any other marae's data, and are only accessible to trustees genuinely authorised for your marae, enforced at the database level, not just hidden on a screen." },
          { text: "Files you upload (documents, compliance evidence, receipts) are stored separately: they are kept private. Only signed-in users of your marae can open them, and each file opens through a temporary link that stops working after about an hour. Only trustees can upload, replace, or delete them. Your data is encrypted both in storage and when it's being accessed." },
        ] },
        { q: 'Does MaraeHub watch for suspicious login activity?', a: [
          { text: 'Yes. A daily automated check looks for any single account with an unusually high number of failed sign-in attempts in a short window — a common early sign of an automated attack trying to guess a password.' },
          { text: "Real, honest scope: this watches the app's own sign-in screen. It does not see attempts made directly against the underlying authentication service, bypassing the app entirely, and it does not cover the separate community sign-in link (which uses a one-time secret link rather than a guessable password, so it isn't exposed to this kind of attack the same way). This is a first layer against the common case, not a defence against a determined, targeted attacker." },
        ] },
        { q: 'Does MaraeHub watch for unusually large data exports?', a: [
          { text: "Yes. When someone exports the Finance accountant CSV report, MaraeHub records who exported it and how many rows it contained. A daily automated check flags any single export far larger than normal, so an unusually large pull of financial data doesn't go unnoticed." },
          { text: "Real, honest scope: the daily check covers the Finance CSV export specifically. The \"Download a copy of our records\" button in Settings is also recorded (who downloaded it, when, and how many rows) but is not part of this daily check. Other downloads (a single document, a single invoice) are one record at a time, not bulk exports, and aren't covered by this check." },
        ] },
        { q: 'Is our marae\'s information backed up?', a: [
          { text: 'Yes, in two ways:' },
          { items: [
            "Your marae's records are backed up automatically every day, and the last 7 daily backups are kept. If something goes badly wrong, your records can be restored to one of those days.",
            "Files you have uploaded (documents, compliance evidence, receipts) are copied every night to a separate storage area belonging to your marae. Older versions of a file are kept for about 90 days, so a file that is deleted or overwritten by mistake can still be recovered in that time.",
          ]},
          { text: "Real, honest scope: backups are kept so that MaraeHub can restore your records. A restore is done by MaraeHub, not by trustees, and it is not instant. A problem that goes unnoticed for more than 7 days could not be rewound using the daily backups alone. That is one reason we also give you your own copy (see the next question)." },
        ] },
        { q: 'Can we download our own copy of our records?', a: [
          { text: 'Yes. An administrator can go to Settings and click "Download a copy of our records". You get one file holding your marae\'s records as spreadsheets: hui and minutes, resolutions, tasks, compliance and its history, assets, bookings, finance and more. A "READ ME FIRST" file inside explains what is in it.' },
          { text: "It is your own copy, kept outside MaraeHub, so you always hold your records even if MaraeHub were unavailable. Board View reminds administrators to download a fresh copy if it has been a while." },
          { text: "Real, honest scope: it is a snapshot from the day you download it. It does not include the uploaded files themselves (only the list of documents), and it does not include user accounts or login history. It holds private information, so keep it somewhere only trustees can reach." },
        ] },
        { q: 'How are the accounts that run MaraeHub protected?', a: [
          { text: "The main accounts used to run MaraeHub (the software code, the hosting, the database, and the website addresses) are protected with a second sign-in step as well as a password, and the website addresses are set to renew automatically so they cannot lapse by accident." },
          { text: "Real, honest scope: this protects the accounts MaraeHub uses behind the scenes. Your own trustees' sign-ins to MaraeHub are separate. No system is risk-free, which is why the backups and your own downloadable copy matter." },
        ] },
        { q: "How does MaraeHub keep its own software secure?", a: "MaraeHub's underlying software libraries are monitored for known, published security vulnerabilities through GitHub's Dependabot service, which checks automatically and flags when an update is genuinely needed. When a real vulnerability is found, it gets assessed and fixed — safe, non-breaking fixes are applied as soon as they're available; any fix that would require a larger, riskier change is reviewed deliberately rather than applied automatically." },
      ]
    },
    {
      category: 'Decision Register',
      icon: '📋',
      items: [
        { q: 'What is the Decision Register?', a: 'The Decision Register is a single searchable list of every resolution passed across all of your marae\'s meetings. Instead of opening individual meeting records to find a past decision, you can search by keyword and filter by status — Active, Implemented, or Superseded — to find exactly what you need. The register updates automatically whenever a resolution is recorded in any meeting. There are no extra steps and nothing to set up — if a resolution exists in a meeting, it appears in the Decision Register.' },
        { q: 'How do I filter the Decision Register?', a: [
          { text: 'Go to the Minutes tab and open the Decision Register section.' },
          { text: 'Use the search bar to find resolutions by keyword — the search checks both the resolution number and description.' },
          { header: 'Use the status filter buttons to show:', items: [
            'Active resolutions (decisions that are still current)',
            'Implemented (decisions that have been carried out)',
            'Superseded (decisions that have been replaced by a later resolution)',
          ]},
          { text: 'Select "All" to clear the filter and see every resolution at once.' },
        ] },
      ]
    },
    {
      category: 'Documents',
      icon: '📁',
      items: [
        { q: 'How do I open a document? Do I need to download it first?', a: 'No download needed. Click the "Open to view" button on the document. It opens in a new tab, ready to read, and you can save a copy from there if you want one. The link is private and temporary, so it will stop working after about an hour. Just click "Open to view" again to get a fresh one.' },
        { q: 'How do I upload a document?', a: [
          { items: [
            'Go to the Documents tab and click "+ Upload Document".',
            'You can drag and drop a file or click to browse.',
            'Add a title and category (Governance, Finance, Legal, etc) then click Save.',
          ]},
        ] },
        { q: 'What file types can I upload?', a: 'You can upload PDFs, Word documents, Excel spreadsheets, and images. All important marae documents like the charter, trust deed, and policies can be stored here.' },
        { q: 'What do the "Evidence for N compliance items" and "Evidence for N assets" badges mean?', a: 'A document can be linked as evidence from either the Compliance tab or the Assets tab, using their own "Link to Existing Document" option — for example, one Emergency Preparedness Plan document can genuinely be evidence for several compliance items at once, or a warranty document can be linked to the asset it covers. When a document has one or more compliance items or assets linked to it, a separate badge for each appears showing how many, and hovering over either shows which ones. (Resolutions can also link to a document from Minutes, but that link doesn\'t yet show a reverse badge here — a known, logged gap, not a hidden one.)' },
      ]
    },
    {
      category: 'Email Notifications',
      icon: '📧',
      items: [
        { q: 'What are email notifications?', a: 'Email notifications are automatic emails sent to trustees every morning at 8am when something on the marae needs their attention. Instead of having to log in and check each module, MaraeHub sends a summary directly to your inbox so nothing slips through the cracks. You only receive an email on days when there is actually something to act on — there is no daily email if everything is up to date.' },
        { q: 'What triggers an email notification?', a: [
          { text: 'Five types of items trigger notifications.' },
          { items: [
            'Compliance items due within 30 days (a due-soon warning), and separately, compliance items that are now overdue — an alert starting the day the due date passes and repeating weekly until it\'s resolved.',
            'Bookings starting within 48 hours — a heads-up before the marae is due to be used.',
            'Grant deadlines within 14 days — an early reminder to submit or finalise applications in time.',
            'Meeting actions that are overdue by 7 or more days — flagging tasks that have been assigned but not yet completed.',
            'Goals marked as At Risk or Completed — so the full committee stays across strategic progress without needing to open the Goals tab.',
          ]},
        ] },
        { q: 'How do I turn email notifications on or off?', a: 'Go to Settings and open the "Email Notifications" section. Each notification type has its own toggle — you can turn individual types on or off independently. For example, you might keep compliance and grant reminders on but turn off booking notifications if another trustee handles approvals. Changes take effect immediately and apply only to your account — each trustee controls their own notification preferences.' },
        { q: 'What does the "Compliance & Overdue-Action Emails" toggle in Settings do?', a: [
          { text: 'This is a separate, marae-wide switch, not a personal notification preference. It controls whether compliance and overdue-action reminder emails are sent to any trustee at all.' },
          { items: [
            'Admin only — only trustees with the Admin role can see or change it. Standard trustees do not have access to this switch.',
            'It sits above the personal "Email Notifications" preferences: if this switch is off, compliance and overdue-action emails do not go out to anyone, even if a trustee has those two types turned on in their own preferences. If it is on, each trustee\'s own preferences decide whether they personally receive them.',
            'It only affects the Compliance and Overdue Actions notification types — booking, grant, and goal emails are unaffected and always follow each trustee\'s personal preferences.',
          ]},
          { text: 'This exists so a marae can hold off on these two email types marae-wide (for example, while trustees are still getting used to the platform) without needing a code change — an admin can turn it back on themselves whenever they are ready.' },
        ] },
        { q: 'Will I get the same email about the same item every day?', a: 'No, but it depends which type. The due-soon warning (30 days out) won\'t repeat for the same item more than once every 25 days — if a compliance item is still due in 30 days and hasn\'t been updated, you\'ll get one notification, then nothing again for another 25 days. The overdue alert works differently: once an item is actually overdue, MaraeHub reminds at most once every 7 days until it\'s resolved — more frequent, because an overdue item is more urgent than one still approaching its deadline. Either way, you won\'t be emailed daily about the same unresolved issue.' },
        { q: 'Who receives the overdue compliance alert?', a: 'Unlike the due-soon warning, which goes to every trustee who has compliance notifications turned on, the overdue alert goes directly to that item\'s responsible person. If no responsible person is set, or MaraeHub can\'t find a matching email for the name on file, it emails all trustees instead so someone can fix the assignment.' },
      ]
    },
    {
      category: 'Emergency Plan',
      icon: '📖',
      items: [
        { q: 'What is the Emergency Plan module, and how is it different from "Emergency Preparedness" in Compliance?', a: 'Compliance Tracker\'s "Emergency Preparedness" category tracks 10 generic checklist items (renewal dates for your Civil Defence plan, generator, water supply, and so on). The separate Emergency Plan tab (Assets & Safety group) is a full, guided digitisation of the real official Marae Emergency Preparedness Plan (Waikato District Council / Te Puni Kōkiri, Civil Defence Emergency Management) — a genuinely different, more complete document, built directly from the real template.' },
        { q: 'How do I use it?', a: [
          { text: 'Go to Assets & Safety → Emergency Plan. The official document\'s sections are live, plus five extra, MaraeHub-specific sections not part of the original template (see Can We Host?, Response History, Map, Building Plan and Welfare Check below).' },
          { items: [
            'History — the marae\'s own history, in your words.',
            'Hazards — 11 pre-seeded hazard types, each with a Likely Impact and What To Do.',
            'How We\'ll Be Warned — official CDEM reference information.',
            'People — Marae Contacts, Emergency Contacts, Marae Operators, First Aiders, and Specialised Skills.',
            'Can We Host? — five numbers: people you can sleep, people you can seat for a meal, toilets, drinking water stored and backup power. Optional, entered by trustees.',
            'Response History — real, dated record of times the marae has actually supported the community during an emergency.',
            'Map — the marae\'s real location plus hand-added points for water sources, muster/evacuation points, and key assets.',
          ]},
        ] },
        { q: 'What is the Building Plan tab?', a: [
          { text: 'Emergency Plan → Building Plan is a simple plan of your marae with pins for the things people need to find fast. You do not need an existing floor plan.' },
          { list: [
            'No plan? Tap "Draw a simple plan" and start from a typical marae (wharenui, wharekai, kitchen, toilets, marae ātea, carpark and more). Tap "Edit rooms" to drag, resize, rename, reshape, add or remove boxes. Pins sitting inside a box move with it. Boxes click into place at the centre, halves, thirds and the edges of other boxes, so you do not have to line them up by eye. Untick "Snap to centre and edges" to move freely, or tap a box and use the Centre buttons.',
            'Got a plan? Upload a photo, scan or screenshot (JPG or PNG). It is shrunk automatically so it uses very little storage.',
            'Tap a safety item (fire extinguisher, first aid kit, shut-offs, generator, key box, exits and more), then tap the plan where it is. Tap a pin to edit, move or remove it.',
            'To pin a heat pump, fridge or mower, tap "Asset or other", then choose the asset. Its name fills in for you. The asset then shows which plan it is pinned on.',
            'Have the item in Assets already? When you add or edit a pin, pick it under "Linked asset". The pin then shows that asset\'s next service date and gets a red, amber or green ring (overdue, due within 30 days, fine). Service dates are still set in Assets, so there is only one place to keep up to date.',
            'Print plan gives a paper copy with numbered pins and a key.',
            '"What must a marae have?" shows a checklist from your pins, what the law says in plain words, and where each statement comes from.',
          ]},
          { text: 'It is a simple drawing, not to scale. Only trustees can see it. For key boxes, say where the key is kept and never type a code or password, because a printed plan can be seen by anyone. The legal guide is general information, not legal advice. What applies depends on your buildings and how you use them, so check with FENZ and your council. Check the real locations on your regular walk-through.' },
        ] },
        { q: 'Is this the same as uploading our own Emergency Plan to Documents?', a: 'Not exactly. If you already have a real, Civil Defence-endorsed plan on file, upload it to Documents too. The Emergency Plan tab is for actively building and maintaining a real, living plan directly in MaraeHub, and — via the "Emergency Readiness Summary" print button — generating a real, factual document from what you\'ve entered, for your own records or for external use (e.g. supporting a funding application).' },
        { q: 'What does the "Emergency Readiness Summary" actually show?', a: [
          { text: 'A real, factual print-out — deliberately not AI-generated, since a document meant to support a real external funding application needs to be verifiably factual, not paraphrased. It pulls together your History, which hazard types have guidance recorded (clearly labelled as shared regional content, not marae-specific), your People counts (contacts and skilled people), your Emergency Preparedness compliance items and their real check dates, and your Response History.' },
          { text: 'It deliberately does not include the Assets Register — a generator or water tank is just a free-text name inside the broad "Equipment" category, with no reliable field to filter on, so an automated figure there would be a guess, not a fact. Check the Assets Register directly for that.' },
        ] },
        { q: 'What is the "Print Emergency Guide" button, and how is it different from the Readiness Summary?', a: [
          { text: 'A genuinely different document for a genuinely different purpose. The Readiness Summary is a factual record for funding applications and your own files — it deliberately lists only which hazard types have guidance recorded, not the guidance itself. Print Emergency Guide prints the real content: the actual Likely Impact and What To Do text for every hazard with guidance recorded, plus Marae Contacts, Emergency Contacts, and Skilled People with their phone numbers — something usable during an actual emergency, not a record about one.' },
          { text: 'This exists because MaraeHub itself needs power and internet to load — during a real outage, the app cannot help you. Print this guide (or save it as a PDF) in advance and keep a copy somewhere accessible without either. It only reflects what was entered as of the moment you printed it, so reprint after any real change to your hazards, contacts, skilled people, or map.' },
        ] },
        { q: 'What is the Can We Host? section for?', a: [
          { text: 'If Civil Defence asks whether your marae can host people in an emergency, these are the numbers they are likely to want. Enter what is true today and leave a box empty if you do not know. Press "Save and confirm today" so the page shows when the numbers were last checked. After a year it asks you to check them again.' },
          { text: 'The numbers are your marae\'s own figures. They are not a safety check and not a legal requirement. They appear in the Emergency Readiness Summary and the Print Emergency Guide. The "How long would the water last?" box lets you try your own litres-per-person figure. Nothing in it is saved, and MaraeHub does not suggest an amount because the Civil Defence readiness page does not give one.' },
        ] },
        { q: 'What is Response History, and why is it separate from the Incident Register in Compliance?', a: 'Response History records real, dated instances of the marae actually responding to or supporting the community during an emergency — sheltering people, providing meals, welfare checks — with an optional evidence upload (a photo, media coverage, a council acknowledgement letter). This is proof of service, not preparedness, and it\'s a genuinely different kind of record from the Incident Register, which is framed entirely as an adverse-event/health-and-safety log (severity levels, "steps taken to address the incident"). Mixing "we sheltered 40 people during a cyclone" into the same list as "someone slipped on wet flooring" would conflate two different things.' },
        { q: 'What is the Map section, and how do I use it?', a: [
          { text: 'A simple map of the marae\'s real location, with key emergency features marked — water sources, muster/evacuation points, and key assets. Set your marae\'s location once — either by typing its name or address into the search box, or, if search cannot find it, by right-clicking your location on Google Maps and entering the coordinates shown manually. Then use "+ Add Point" for each feature you want marked, giving it a type, a label, and its own coordinates.' },
          { text: 'Once a location is saved, a "View on Google Maps" link appears next to the coordinates, opening that exact point in Google Maps in a new tab.' },
          { text: 'Real, honest limitation: "Muster / Evacuation Point" marks a single rally point, not a routed evacuation path — MaraeHub does not have real path-tracing data to draw an actual route, so a marked point is the honest option rather than a route that looks more precise than it is.' },
          { text: 'The location search box and the map preview both only appear once a Google Maps API key has been configured for MaraeHub. If you see "Search not available" or "Map preview not available", the manual coordinate fields still work, and anything already saved is unaffected — the search and preview just are not connected yet.' },
        ] },
        { q: 'What is the Welfare Check tab, and who can see it?', a: [
          { text: 'A private list of whānau who may need checking on or help in an emergency, like kaumātua living alone. For each person you record their name, phone, where to find them, simple tick-box kinds of help they may need (for example help moving around, or equipment that needs power), who will check on them, and when they were last checked.' },
          { items: [
            'Only trustees can see or change this list. Community members cannot.',
            'If the person is already in Contacts, use "Pick from Contacts" to fill in their name and phone, so you do not type them twice. Only the name and phone are copied. The welfare details stay in this private list, not in Contacts.',
            'You can only add someone if you confirm they, or their whānau, know they are on the list and have agreed.',
            'Please do not record medical conditions or diagnoses, only the kind of help needed.',
            '"Checked by" is picked from your Emergency Contacts, so add those on the Contacts tab first.',
            'Click "✓ Checked today" after someone has been checked on. People who have not been checked, or were checked longest ago, show first.',
          ]},
          { text: 'The "Print list" button prints the list on its own, marked confidential. It is deliberately not part of Print Emergency Guide or the Emergency Readiness Summary, so names are never printed by accident. Keep any printed copy somewhere safe and shred old ones.' },
        ] },
        { q: 'Why are people on the Welfare Check not marked on the Contacts list?', a: [
          { text: 'On purpose. Contacts is the general directory of people who log in or do a job for the marae, so it is seen in more places (filters, detailed view, any print). Whether someone needs help in an emergency is private, so it lives only in the trustees-only Welfare Check list.' },
          { items: [
            'A badge such as 🔥 Fire Warden says what a person can do for the marae. Needing help is different, and is never shown on Contacts.',
            'Kaumātua often have no login or email, so they do not need a Contacts entry at all.',
            'If someone is in both lists, use "Pick from Contacts" in the Welfare Check. It copies their name and phone once and adds nothing to their Contacts record.',
          ]},
        ] },
        { q: 'Is the Emergency Plan tool finished?', a: 'Honestly, not fully — 5 of the real document\'s 14 sections are live, plus the extra Response History, Map, Building Plan and Welfare Check sections above. The Building Plan is a simple sketch with pins, a starting point rather than a full site plan. The Welfare Check tab is a simple version of the official template\'s confidential vulnerable-persons section, not a copy of it. The rest of the official template (service providers, infrastructure, inventory, yearly targets, and the emergency contact tree) is planned but not built.' },
      ]
    },
    {
      category: 'Emergency Preparedness',
      icon: '🆘',
      items: [
        { q: 'Why does Emergency Preparedness have its own section?', a: 'Marae are recognised welfare centres under the New Zealand Civil Defence and Emergency Management Act 2002. Your marae may be called upon to house whānau during a flood, earthquake, or storm — often with little warning. Emergency Preparedness is treated separately because it carries the highest community risk if neglected. The tracker highlights these items in deep red to ensure they are never overlooked.' },
        { q: 'What items are automatically set up for me?', a: [
          { header: 'MaraeHub pre-loads ten standard emergency preparedness items when you first open the Compliance tab:', items: [
            'Civil Defence Emergency Plan',
            'Emergency contact list',
            'Generator check',
            'Water supply inspection',
            'Food and supply kit',
            'Community welfare register',
            'First aid kit',
            'Evacuation routes',
            'Emergency communications plan',
            'A structural storm-readiness check',
          ]},
          { text: 'These reflect standard Civil Defence guidance for marae welfare centres.' },
        ] },
        { q: 'How do I mark an item as done?', a: (SCHEDULE_NO_DONE_HELP && TASK_CYCLE_HELP) ? "This marae does not use the ✓ Done button. When the item is coming due or overdue, a task for it appears on the Task Board. Complete that task there. MaraeHub records it in the item’s History, sets Last done to today and, if the item repeats (for example every 3 or 6 months), moves the next due date forward by that interval." : 'Open the Compliance tab, find the Emergency Preparedness item, and click the "✓ Done" button on the right. If the item has a renewal schedule (e.g. every 3 or 6 months), MaraeHub will automatically set the next due date forward by that interval. The item moves from Overdue or Due Soon to Compliant immediately.' },
        { q: 'Does it create a task automatically?', a: 'Yes. If an Emergency Preparedness item is overdue, MaraeHub automatically creates a High-priority task in the Task Board — prefixed with "OVERDUE:" — so it appears alongside all other open work for your committee. When a trustee marks the compliance item as done from the Compliance tab, or completes the task from the Task Board, both records are updated automatically.' },
        { q: 'How often should each item be reviewed?', a: [
          { header: 'Renewal periods vary by item:', items: [
            'The Civil Defence Emergency Plan and community welfare register should be reviewed annually.',
            'Emergency contact lists, water supply, food kits, and first aid kits every 6 months.',
            'The generator should be tested quarterly.',
          ]},
          { text: 'MaraeHub tracks these cycles for you — once you record a completion date, the next due date is set automatically.' },
        ] },
        { q: 'Where does it show in the Board View?', a: 'Any overdue or unscheduled Emergency Preparedness item appears as a red alert at the very top of the Board View — above all other alerts — because it is treated as the highest-risk category. The Smart Insights panel also surfaces a specific message about Civil Defence readiness so it is visible at every board meeting.' },
      ]
    },
    {
      category: 'Finance Automation',
      icon: '⚡',
      items: [
        { q: 'Does Finance update automatically when a booking is approved?', a: 'Yes. When a trustee approves a booking, MaraeHub automatically creates a placeholder income record in the Finance tab under the Hire Income category. The amount is set to $0 because the actual hire fee may not be confirmed yet — a trustee just needs to open that record and enter the correct amount once it is agreed. This means the booking is always reflected in Finance straight away, without anyone needing to remember to add it manually.' },
        { q: 'Does Finance update automatically when a grant is approved?', a: 'Yes. When a grant is marked as Approved in the Grants tab, MaraeHub automatically creates a confirmed income record in Finance for the full grant amount. Because the amount is already recorded in the grant, no manual entry is needed — the income record is created with the correct figure, funder name, and category automatically.' },
        { q: 'What happens to the Finance record if a booking is declined or cancelled?', a: 'If a booking that already has a placeholder income record is later declined or cancelled, MaraeHub automatically removes that placeholder from Finance. You do not need to go in and delete it manually. This keeps your income records accurate and prevents incomplete placeholder entries from appearing in your financial reports.' },
        { q: 'Why does the booking income record show $0?', a: 'The $0 placeholder is created at the point of approval so the booking is immediately reflected in Finance — but the exact hire fee is often not confirmed until after the committee has spoken to the hirer. Open the income record in the Finance tab, enter the agreed hire fee, and save. The FY Summary totals will update straight away.' },
        { q: 'How do I send an invoice for a hire fee?', a: [
          { text: 'Go to the Bookings tab and find an approved booking, then click "🧾 Invoice".' },
          { text: 'Enter or confirm the hire fee — this updates the same income record already created in Finance, so nothing is duplicated.' },
          { header: 'From there you can:', items: [
            'Print or save the invoice as a PDF to send yourself',
            'Email it directly to the customer',
            'Mark it as Sent if you deliver it another way',
            'Mark it as Paid once payment is received',
          ]},
          { text: 'Add your bank account or payment instructions once in Settings → Payment Details, and they will appear on every invoice automatically.' },
        ] },
        { q: 'Can I email an invoice directly to a customer?', a: 'Yes, using the "✉️ Email Invoice" button — but email delivery is still being finalised on our end, so it may not yet reach every customer reliably. Printing or saving the invoice as a PDF and sending it yourself works reliably right now, and is the safer option until email delivery is confirmed.' },
        { q: 'Does marking an invoice as Paid update my Finance totals?', a: 'Marking an invoice as Paid updates the same income record Finance already created for that booking — it does not create a separate entry. Your FY Summary and Balance Sheet totals count the income amount as soon as it is entered, regardless of invoice status, so Paid simply confirms the money has actually come in rather than changing any total.' },
      ]
    },
    {
      category: 'Finance Manager',
      icon: '📊',
      items: [
        { q: 'How do I record income?', a: [
          { text: 'Go to the Finance tab and click the "Income" section, then "+ Add Income".' },
          { header: 'Enter:', items: [
            'The date',
            'Description',
            'Amount',
            'Category (e.g. Grants & Funding, Hire Income, Donations)',
            'Status (Confirmed or Pending)',
          ]},
          { text: 'Save — the income appears in the table and updates the FY Summary totals at the top.' },
        ] },
        { q: 'How do I record an expense?', a: [
          { text: 'Go to the Finance tab and click the "Expenses" section, then "+ Add Expense".' },
          { header: 'Enter:', items: [
            'The date',
            'Description',
            'Amount',
            'Category',
            'Payee',
            'Reference number',
          ]},
          { text: 'You can upload a receipt for record-keeping.' },
          { text: 'The payee field now searches your Contacts list — start typing a name to see suggestions, or type a new name if the payee is not in your contacts.' },
        ] },
        { q: 'How does the Payee field work?', a: 'When adding an expense, the Payee field searches your Contacts list automatically as you type. Click a suggestion to use that contact\'s name, or type a new name freely if the payee is not in your contacts. This keeps expense records consistent with your existing contacts and makes reconciliation easier.' },
        { q: 'What is the Balance Sheet?', a: [
          { text: "The Balance Sheet section gives you a point-in-time snapshot of your marae's financial position — total assets minus total liabilities equals net worth." },
          { text: 'Cash and bank balances, loans, and outstanding payments are entered manually.' },
          { text: 'Equipment value is pulled automatically from the Assets Register.' },
          { text: 'The balance sheet is saved separately from income and expense records.' },
        ] },
        { q: 'What are the Investments fields on the Balance Sheet?', a: [
          { header: 'The Balance Sheet Assets section includes four investment fields:', items: [
            'Term Deposits',
            'Shares & Bonds',
            'Property Investments',
            'Other Investments',
          ]},
          { text: 'Enter the current value of each.' },
          { text: 'You can add a notes field to describe specific investments (e.g. ANZ term deposit, Māori Authority shares).' },
          { text: 'All investment values are included in the Total Assets calculation and appear in the AGM Report.' },
        ] },
        { q: 'How do I set a budget?', a: 'Go to the Finance tab and click the "Budget" section. For each expense category, enter the budgeted amount for the current financial year. MaraeHub compares actual spend against these budgets in real time — categories over budget show as red in the expense table and trigger an amber alert in the Board View.' },
        { q: 'What does the AGM Report include?', a: [
          { text: 'The AGM Report is a print-ready financial summary for your Annual General Meeting.' },
          { text: 'Go to Finance > Reports and click "Generate AGM Report".' },
          { header: 'It includes:', items: [
            'A full income breakdown',
            'Expense vs budget comparison',
            'The Balance Sheet snapshot including investments, loans, and net worth',
          ]},
          { text: 'You can print it or save as PDF.' },
        ] },
      ]
    },
    {
      category: 'Bank Reconciliation',
      icon: '🏦',
      items: [
        { q: 'What is Bank Reconciliation?', a: 'Bank Reconciliation compares your actual bank statement against what has been recorded in Finance, so you can see straight away if any money is missing from your records or if anything in Finance never actually cleared the bank. It works with a CSV export from any bank, so you do not need a specific bank format.' },
        { q: 'How do I upload a bank statement?', a: [
          { text: 'Go to Finance and select the Bank Reconciliation tab.' },
          { text: 'Export a CSV statement from your online banking for the period you want to check.' },
          { text: 'Click "Choose CSV file" and select the file you exported.' },
          { text: 'MaraeHub reads the file and shows the column names it found, so you can confirm it read the file correctly.' },
        ] },
        { q: 'How do I map the columns?', a: [
          { text: 'The first time you use Bank Reconciliation, you will see a blank mapping form.' },
          { header: 'Choose:', items: [
            'Which column is the Description',
            'Which column is the Date, and the date format your bank uses',
            'Whether your bank uses a single signed Amount column, or separate Debit and Credit columns',
          ]},
          { text: 'A live example from your file is shown next to each choice, so you can check it looks right before saving. Click "Confirm mapping" once it does.' },
          { text: 'MaraeHub remembers this mapping for next time. If a later file uses the same columns, you will see a short summary asking you to confirm it is still correct, instead of filling in the form again.' },
        ] },
        { q: 'What happens when I compare against Finance?', a: 'Click "Compare against Finance records" once your mapping is confirmed. MaraeHub checks every transaction in your file against Finance by date and amount, and sorts the results into three groups: Matched, transactions on the bank statement that are not recorded in Finance, and records in Finance that did not appear on the bank statement.' },
        { q: 'How do I add a missing transaction to Finance?', a: [
          { text: 'For each transaction listed as on the bank statement but not recorded, choose Income or Expense using the toggle.' },
          { text: 'Pick a category from the dropdown, the same categories used in the Finance Income and Expenses forms.' },
          { text: 'Click "Add to Finance". The transaction is created as a real Finance record using the date, amount, and description from your bank statement, and it is marked as added so it cannot be added twice.' },
        ] },
        { q: 'Can I save my progress and finish later?', a: [
          { text: 'Yes. Click "Save Reconciliation" at any point, whether every transaction has been added, only some, or none yet.' },
          { text: 'Each statement is saved as one record, matched by the filename and the date range it covers, so saving again later updates the same record instead of creating a duplicate.' },
          { text: 'Past reconciliations appear in a list at the top of the Bank Reconciliation tab, showing the date range, when it was last saved, who saved it, and how many transactions are matched, added, or still pending.' },
          { text: 'Click "Edit" on any past reconciliation to reopen it. Everything already added stays marked as done, and the rest can be continued without re-uploading the file.' },
        ] },
      ]
    },
    {
      category: 'Financial Reports',
      icon: '📊',
      items: [
        { q: 'What reports are available?', a: 'Profit & Loss summary and General Ledger, both accessible from Finance → Reports tab.' },
        { q: 'What is the General Ledger?', a: 'A chronological list of every income and expense transaction with a running balance — the same format your accountant expects to see.' },
        { q: 'Can I change the date range?', a: 'Yes. Use the period selector to view This Financial Year, Previous Financial Year, or a Custom Range.' },
        { q: 'How do I print or export?', a: 'Click Generate AGM Report to open a print-ready view. Click General Ledger to open and print the full transaction list. Use your browser\'s print-to-PDF option to save as PDF.' },
      ]
    },
    {
      category: 'Financial Report & Governance Report',
      icon: '📄',
      items: [
        { q: 'What are the Financial Report and Governance Report buttons?', a: 'Two buttons at the top of Board View, next to Print, that generate a clean, print-ready document instead of a snapshot of your screen. Both are entity-aware — generate one for a specific entity, or for your whole marae.' },
        { q: 'What does the Financial Report show?', a: 'Income, Expenses, and your Net Surplus or Deficit — nothing else. If your marae has Xero connected, it shows a note explaining that Xero\'s totals cannot be broken down by entity instead of a figure.' },
        { q: 'What does the Governance Report show?', a: [
          { text: 'A full picture, not just the exceptions Board View highlights on screen:' },
          { items: [
            'Compliance — every item with its status, plus the same Overdue/Due Soon/Not Yet Assessed/Compliant tile counts shown on Board View',
            'Risk Register — every risk with its rating and status, not just High-rated ones',
            'Assets — your physical asset register (name, category, location, condition, value)',
          ]},
          { text: 'Inventory items (linen, kitchen supplies, etc.) are not included here — use the Assets tab\'s own "🖨️ Print Stocktake" button for those.' },
        ] },
        { q: 'How do I generate a report for one specific entity?', a: 'Use the entity dropdown next to the report buttons on Board View to choose an entity, then click either report button. It opens in a new tab, ready to print or save as PDF. Choose "All Entities" for a whole-marae version of the same report.' },
        { q: 'Does this replace the Print button?', a: 'No. Print still does exactly what it always has — a snapshot of whatever is currently on your screen. Financial Report and Governance Report are separate, purpose-built documents designed to be handed to trustees or an entity\'s own committee.' },
      ]
    },
    {
      category: 'AI Reports',
      icon: '✨',
      items: [
        { q: 'Why does it ask me to enable AI features before it will write a report?', a: 'AI features are off for every marae until an administrator turns them on. This is your marae\'s choice, not ours. An administrator can turn them on, or off again, any time in Settings under "AI Drafting" (Enable AI features). The same switch covers Draft with AI in Minutes, Draft Application (AI) in Grants and the four AI reports. If you are not an administrator, ask one to switch it on. Please do not include sensitive personal, whānau, tangi or dispute details in notes you send.' },
        { q: 'What are the AI Governance Report, AI Financial Report, AI Compliance Report, and AI Actions & Tasks Report?', a: 'Four buttons at the top of Board View that use AI to write a plain-English narrative report — an opening summary, what needs attention, and specific recommendations, not just a formatted document of your numbers.' },
        { q: 'How is this different from the Financial Report and Governance Report buttons?', a: 'Financial Report and Governance Report produce a formatted document with your real numbers, ready to print or hand out as-is. The four AI reports use that same real data to write a narrative analysis in plain English, with recommendations — a different kind of document for a different purpose.' },
        { q: 'What does the AI Financial Report cover?', a: 'Income, expenses, budget variance, deficit or surplus, and any unusual spending worth flagging, followed by 3-5 recommendations in priority order. If your marae has not recorded any income or expenses yet, it says so honestly rather than generating an empty analysis.' },
        { q: 'What does the AI Governance Report cover?', a: 'Compliance, risk, tasks, projects, bookings, and goals across the marae, followed by 3-5 recommendations in priority order.' },
        { q: 'What does the AI Compliance Report cover?', a: [
          { text: 'Compliance items by category, your risk register, and how much emergency hazard guidance you have documented — each written up as a Fact, then a Risk, then a Recommendation, so it is clear what the data actually shows versus what MaraeHub thinks it might mean.' },
          { text: 'If a category or your risk register has nothing recorded yet, the report says so plainly as its own finding rather than skipping it or assuming everything is fine. It is not legal advice — it never states that your marae is or is not legally compliant, only what has or has not been recorded.' },
        ] },
        { q: 'What does the AI Actions & Tasks Report cover?', a: [
          { text: 'Four things, covering your whole marae — tasks and meeting actions are not scoped by entity, so this report is not entity-aware the way the others are:' },
          { items: [
            'Overdue tasks and meeting actions, listed by name and who they are assigned to',
            'Unassigned tasks and actions — open work nobody has been given ownership of',
            'Workload concentration — who is currently carrying the most open items, and how much of it is overdue',
            'Stalled workflows — any active workflow that has had no tasks completed in 14 or more days, the same definition used in the Workflow Activity panel',
          ]},
          { text: 'It also checks whether your marae has ever marked a task completed or cancelled at all, and says so plainly if not — that pattern is a real, notable fact worth surfacing on its own, separate from what is currently overdue.' },
        ] },
      ]
    },
    {
      category: 'Finding Your Way Around',
      icon: '🗺️',
      items: [
        { q: 'How is the navigation organised?', a: [
          { text: 'The navigation is grouped into five sections.' },
          { items: [
            'The Dashboard is your starting point — a summary of recent bookings, active projects, and community feedback.',
            'Governance covers the Board View, Minutes, and Goals.',
            'Operations covers Tasks (the Task Board), ' + (SCREEN_LABEL_HELP === 'Compliance' ? 'the Compliance Tracker' : 'the ' + SCREEN_LABEL_HELP) + ', Bookings, Calendar, Notices, Contacts, and Workflows.',
            'Assets & Safety covers the Assets register, the Risk Register, and the Emergency Plan.',
            'Funding & Projects covers Grants and Projects, and Finance for administrators.',
            'Admin covers Documents and Settings.',
          ]},
        ] },
        { q: 'What is the Board View?', a: [
          { text: 'Board View is a single-screen summary designed for trustee meetings.' },
          { header: 'It shows:', items: [
            'Red and amber alerts for anything urgent',
            'Smart Insights with recommended actions',
            'KPI tiles for bookings and ratings',
            'Strategic goals progress',
            'Compliance status',
            'Upcoming bookings',
            'Active projects',
            'Open meeting actions',
            'The grants pipeline',
            'Asset service reminders',
            'All open tasks grouped by source',
          ]},
          { text: 'You can print it directly from the browser using the Print button.' },
        ] },
        { q: 'What is the Dashboard?', a: [
          { text: 'The Dashboard is your personal landing page when you log in.' },
          { header: 'It shows:', items: [
            'A quick count of pending bookings, active projects, and assets',
            'A list of recent booking requests you can click through to',
            'A progress view of active projects',
            'A summary of community feedback ratings',
          ]},
          { text: 'Click any stat tile to jump straight to that module.' },
        ] },
        { q: 'What does the Goals tab do?', a: 'Goals & Reporting lets your committee set strategic goals and track them automatically using data from other modules. Link a goal to a project, compliance item, or grant and the progress percentage updates without any manual entry. Goals appear in the Board View with a traffic light — green for on track, orange for at risk, red for behind schedule.' },
        { q: 'What is the Notices tab?', a: 'The Noticeboard is where trustees post announcements for the whole community. Community members can read notices when they log in but cannot edit them. Categories include General, Urgent, Event, and Maintenance. Use Urgent for anything requiring immediate action or awareness.' },
        { q: 'Can community members see all of this?', a: 'No. Community members see a simplified portal with three sections: Book the Marae (3-step booking wizard), My Bookings (their booking history and feedback), and the Calendar and Noticeboard. All governance modules — Compliance, Goals, Board View, Minutes, Tasks, Assets, Grants, Projects, Contacts, Documents — are trustee-only.' },
      ]
    },
    {
      category: 'Fire Safety Readiness',
      icon: '🔥',
      items: [
        { q: 'What does Fire Safety Readiness track?', a: [
          { text: 'Fire safety is spread across four modules working together, rather than one single fire safety screen — Compliance, Emergency Plan, Assets, and Workflows.' },
          { items: [
            'Compliance — 5 real fire safety items with their own renewal cadences',
            'Emergency Plan — a Fire hazard entry with likely impact and what to do',
            'Assets — your fire extinguishers and fire alarms, each with a service reminder',
            'Workflows — a real, detailed step-by-step fire safety check process',
          ]},
        ] },
        { q: 'What are the 5 fire safety compliance items?', a: [
          { items: [
            'Fire extinguishers — inspected and serviced (annually)',
            'Fire alarms — tested and detection confirmed working (6-monthly)',
            'Emergency exits — checked clear, signed and operational (6-monthly)',
            'Evacuation scheme — reviewed and trial evacuation completed (6-monthly)',
            'Fire warden arrangements — trained and refreshed (6-monthly)',
          ]},
          { text: 'Go to the Compliance tab to see their current status and mark them done as you complete each check.' },
        ] },
        { q: 'Will trustees actually be reminded when something is due?', a: 'Yes — genuinely, not just in theory. Once a fire safety item has a real due date set, MaraeHub emails trustees automatically starting 30 days before it\'s due (see Email Notifications). This was quietly broken behind the scenes until recently — it\'s now confirmed working end-to-end, including for these fire safety items specifically.' },
        { q: 'What is the Fire Safety Compliance Check workflow?', a: [
          { text: 'The Evacuation scheme compliance item is linked to a real, 10-step workflow covering the whole annual review process — reviewing the evacuation plan, inspecting extinguishers, testing alarms, checking exits, booking warden training, running a drill, servicing equipment, updating contacts, updating the compliance record, and filing certificates.' },
          { text: 'Open ' + (SCREEN_LABEL_HELP === 'Compliance' ? 'Compliance' : 'the ' + SCREEN_LABEL_HELP) + ', find "Evacuation scheme — reviewed and trial evacuation completed", and click "⚙️ Start Workflow →" to begin it. It appears in the Workflows tab and Task Board like any other workflow.' },
        ] },
        { q: 'What does the Emergency Plan show for Fire?', a: 'Go to Assets & Safety → Emergency Plan → Hazards, and open "Fire". It has real Likely Impact and What To Do content, based on Fire and Emergency New Zealand\'s own marae evacuation scheme guidance — including the exact alert procedure ("Fire, Fire, Fire" / "He ahi, He ahi"), the 111 call, and reporting to the Fire Warden at your assembly point.' },
        { q: 'What fire equipment is tracked in Assets?', a: 'Fire Extinguishers and Fire Alarms / Smoke Detectors are recorded in the Assets tab, each with its own service reminder — annual for extinguishers, and a test/battery check for alarms. Use "🔔 Reminders" on each asset to mark them serviced once checked.' },
        { q: 'How do I record who your Fire Warden is?', a: 'Go to Contacts, add or edit the relevant person, and tick the 🔥 Fire Warden checkbox in the form. Once ticked, they show a 🔥 Fire Warden badge in the Contacts list, and you can filter the whole list down to just Fire Wardens using the 🔥 Fire Wardens pill at the top. Their name also appears automatically next to the "Fire warden arrangements" item in Compliance, so trustees can see who\'s responsible without digging through Contacts.' },
        { q: 'What do I still need to do myself?', a: [
          { text: 'Honestly, one thing MaraeHub still cannot fill in for you — it\'s a real decision for your trustees, not something the system can decide.' },
          { items: [
            'Real supporting documents — your actual evacuation plan and any extinguisher/alarm service certificates, uploaded to Documents once you have them.',
          ]},
          { text: 'Naming your actual Fire Warden is also still your trustees\' call — but the mechanism for recording it (the checkbox, the filter, and the Compliance display) is now fully built and ready; there\'s no longer anything to build, just a name to decide on.' },
          { text: 'Everything else — the compliance items, the linked workflow, the Emergency Plan entry, the equipment records, the email reminders, and the Fire Warden tracking — is already set up and genuinely working.' },
        ] },
      ]
    },
    {
      category: 'Water Safety Readiness',
      icon: '💧',
      items: [
        { q: 'What does Water Safety Readiness track?', a: [
          { text: 'Like Fire Safety, water safety is spread across the modules that already exist, not one single water screen — Compliance, Emergency Plan, and Workflows.' },
          { items: [
            'Compliance — a dedicated Water category with 3 real items and their own renewal cadences',
            'Emergency Plan — a Water Contamination hazard entry with likely impact and what to do',
            'Workflows — a real, detailed step-by-step water contamination response process',
          ]},
        ] },
        { q: 'What are the 3 water compliance items?', a: [
          { items: [
            'Drinking water testing and monitoring — confirmed against your supply\'s requirements (6-monthly)',
            'Water treatment system — serviced and confirmed working, if applicable (12-monthly)',
            'Water supply classification and registration — confirmed with Taumata Arowai (12-monthly)',
          ]},
          { text: 'Go to Compliance and filter by the 💧 Water category to see their current status and mark them done as you complete each check.' },
        ] },
        { q: 'Will trustees actually be reminded when something is due?', a: 'Yes — these are ordinary compliance items, so they use the exact same email reminder mechanism as everything else in Compliance. Once a water item has a real due date set, MaraeHub emails the responsible trustee automatically starting 30 days before it\'s due (see Email Notifications).' },
        { q: 'What is the Water Contamination Response workflow?', a: [
          { text: 'A real, 10-step workflow covering what to do if your water supply is suspected or confirmed unsafe — stopping use, providing alternative water, notifying Taumata Arowai and Public Health if advised, arranging retesting, repairing the cause, confirming results before resuming use, logging the incident, and closing out the record.' },
          { text: 'Unlike the Fire Safety workflow, this one is not linked to a specific compliance item — a water contamination event is something that happens unexpectedly, not a scheduled annual review. Go to the Workflows tab and start "Water Contamination Response" directly from the template list whenever it is actually needed.' },
        ] },
        { q: 'What does the Emergency Plan show for Water Contamination?', a: 'Go to Assets & Safety → Emergency Plan → Hazards, and open "Water Contamination". It has real Likely Impact and What To Do content, based on current Taumata Arowai guidance — including the real 0800 454 717 hotline for an imminent risk of serious illness or death, and the standard notify-us process for less urgent issues.' },
        { q: 'What do I still need to do myself?', a: [
          { text: 'Honestly, the most important thing MaraeHub cannot fill in for you — it is a real decision for your trustees, not something the system can determine.' },
          { items: [
            'Your real water supply classification and testing requirements — these depend on your specific supply (source, treatment, whether it is a public/community or self-supply) and must be confirmed directly with Taumata Arowai, not guessed or assumed here.',
          ]},
          { text: 'MaraeHub gives you a structured place to record what you have been told applies to your supply, track the dates and responsible trustee, store the evidence, and get reminded — a record-keeping and reminder aid, not a compliance decision-maker. Using this system does not, on its own, make your marae\'s water supply legally compliant.' },
          { text: 'Everything else — the compliance items, the standalone workflow, and the Emergency Plan entry — is already set up and genuinely working.' },
        ] },
      ]
    },
    {
      category: 'Drought / Water Shortage Readiness',
      icon: '☀️',
      items: [
        { q: 'What does Drought / Water Shortage Readiness track, and how is it different from Water Safety Readiness?', a: [
          { text: 'Water Safety Readiness (above) is entirely about your water becoming unsafe to drink — contamination, testing, treatment. This is genuinely different: it\'s about your water supply running short or being restricted, whether from drought, dry weather, or council water restrictions. It\'s tracked across two modules — Emergency Plan and a standalone Workflow — deliberately without a new Compliance category (see below).' },
          { items: [
            'Emergency Plan — a Drought / Water Shortage hazard entry with likely impact and what to do',
            'Workflows — a real, staged step-by-step drought response process',
          ]},
        ] },
        { q: 'Why no new Compliance category for this, unlike Water Safety?', a: 'The Water compliance items exist because there\'s a real, recurring regulatory obligation behind them — Taumata Arowai testing and registration requirements with genuine renewal dates. Drought preparedness doesn\'t have an equivalent individual regulatory requirement to track, so adding a Compliance item for it would have been a fake obligation, not a real one. Instead, the existing "Water supply — 10,000L tank or alternative checked" item under Emergency Preparedness now also mentions confirming your tank represents a real reserve above everyday use.' },
        { q: 'What does the Emergency Plan show for Drought / Water Shortage?', a: 'Go to Assets & Safety → Emergency Plan → Hazards, and open "Drought / Water Shortage". It has real Likely Impact and What To Do content sourced from Civil Defence/Get Ready, NIWA/Earth Sciences New Zealand, Taumata Arowai\'s dry-weather guidance, and MPI — including the real Civil Defence emergency water minimum (3 litres per person per day, for 3 or more days), and why this matters now: Earth Sciences New Zealand declared a "Very Strong" El Niño on 2 July 2026, with the greatest drought risk over the northern and eastern North Island and eastern South Island this spring and summer.' },
        { q: 'What is the Drought / Water Shortage Response workflow?', a: [
          { text: 'A real, 9-step staged response — check your district\'s real drought status (NZ Drought Index), confirm your real tank or bore capacity, cut non-essential use early (before restrictions become mandatory), confirm any water carrier is on Taumata Arowai\'s real Public Register (Hinekōrako) before booking, follow supplier or council restrictions exactly, protect your emergency reserve from everyday use, treat any untreated water before drinking, log the event, and restock afterwards.' },
          { text: 'Like Water Contamination Response, this is not linked to a specific compliance item — drought is a developing situation you respond to as it unfolds, not a scheduled annual review. Go to the Workflows tab and start "Drought / Water Shortage Response" directly from the template list whenever it is actually needed.' },
        ] },
        { q: 'What do I still need to do myself?', a: [
          { text: 'Honestly, the most important thing MaraeHub cannot do for you — it is a real, ongoing judgement call for your trustees, not something the system can determine.' },
          { items: [
            'Your real tank/bore capacity and how many days of normal use it represents — MaraeHub doesn\'t measure your water supply, it gives you a structured place to record what you know.',
            'Whether your water carrier is genuinely on Taumata Arowai\'s Public Register (Hinekōrako) — check directly, don\'t assume.',
          ]},
          { text: 'MaraeHub gives you the real, sourced guidance, a place to record it, and a staged workflow to follow — a preparedness and reminder aid, not a substitute for monitoring your actual supply.' },
        ] },
      ]
    },
    {
      category: 'Flood / Emergency Preparedness Readiness',
      icon: '🌊',
      items: [
        { q: 'What does Flood Readiness track?', a: [
          { text: 'Unlike Fire and Water Safety, flood readiness is tracked across two modules, not three — Compliance and Emergency Plan. There is no dedicated workflow, and that is a deliberate choice, not a gap (see below).' },
          { items: [
            'Compliance — a real LIM-report review item under the Emergency Preparedness category',
            'Emergency Plan — a Flood hazard entry with likely impact and what to do',
          ]},
        ] },
        { q: 'What is the flood compliance item?', a: [
          { items: [
            'LIM report reviewed for known flood-hazard information (24-monthly)',
          ]},
          { text: SCHEDULE_NO_DONE_HELP ? 'Go to Compliance and filter by the Emergency Preparedness category to see its current status. When it is coming due, complete its task on the Task Board once you\'ve requested and reviewed your marae\'s current LIM report.' : 'Go to Compliance and filter by the Emergency Preparedness category to see its current status and mark it done once you\'ve requested and reviewed your marae\'s current LIM report.' },
        ] },
        { q: 'Will trustees actually be reminded when this is due?', a: 'Yes — this is an ordinary compliance item, so it uses the exact same email reminder mechanism as everything else in Compliance. Once it has a real due date set, MaraeHub emails the responsible trustee automatically starting 30 days before it\'s due (see Email Notifications).' },
        { q: 'What does the Emergency Plan show for Flood?', a: 'Go to Assets & Safety → Emergency Plan → Hazards, and open "Flood". It has real Likely Impact and What To Do content, based on Get Ready / National Emergency Management Agency guidance — including the real before/during/after guidance: check your marae\'s real flood risk via your local council\'s flood viewer (https://www.naturalhazardsportal.govt.nz links to every regional council\'s own hazard maps) and know your evacuation route to higher ground before anything happens, head for higher ground immediately and never walk, swim or drive through floodwater during an event, and only return once Civil Defence confirms it\'s safe afterwards.' },
        { q: 'Why is there no Flood Response workflow, unlike Fire, Water, and Drought?', a: 'A step-by-step workflow fits an orderly, sequential response you work through — water contamination (stop use, notify, retest, resume) and drought (monitor, conserve, follow restrictions, restock) are both genuinely staged like that. It doesn\'t fit a flood the same way. A flood is fast-moving and chaotic — the real guidance is "get to higher ground immediately," not "work through steps 1 through 6." That real guidance is already fully captured in the Emergency Plan\'s Flood hazard entry, so a separate workflow would just repeat it in a second place.' },
        { q: 'What do I still need to do myself?', a: [
          { text: 'Honestly, the most important thing MaraeHub cannot do for you — it is a real council/Civil Defence determination, not something the system can work out.' },
          { items: [
            'Your marae\'s actual flood-risk exposure — request a current LIM report from your local council and record what it shows. The absence of flood information on a LIM does not mean no risk exists, only that none has been identified in the council\'s current data.',
          ]},
          { text: 'MaraeHub gives you a structured place to record the real guidance, track the review date and responsible trustee, and get reminded — a record-keeping and reminder aid, not a compliance decision-maker. Using this system does not, on its own, tell you whether your marae is in a flood-risk area.' },
          { text: 'Everything else — the compliance item and the Emergency Plan entry — is already set up and genuinely working.' },
        ] },
      ]
    },
    {
      category: 'Building Compliance / BWOF Readiness',
      icon: '🏛️',
      items: [
        { q: 'What does Building Compliance / BWOF Readiness track?', a: [
          { text: 'This one is simpler than Fire, Water, and Flood readiness — it lives in a single module, Compliance, not spread across Emergency Plan or Workflows. A Building Warrant of Fitness is an ongoing building-code administrative obligation, not an emergency hazard, so it does not have an Emergency Plan hazard entry the way Fire or Flood do.' },
          { items: [
            'Compliance — a real Building category item covering your Building Warrant of Fitness',
          ]},
        ] },
        { q: 'What is the Building Warrant of Fitness compliance item?', a: [
          { items: [
            'Building Warrant of Fitness — annual renewal, only if your building has a compliance schedule (12-monthly)',
          ]},
          { text: SCHEDULE_NO_DONE_HELP ? 'Go to Compliance and filter by the 🏛️ Building category to see its current status. When it is coming due, complete its task on the Task Board once you have confirmed your real position with your council.' : 'Go to Compliance and filter by the 🏛️ Building category to see its current status and mark it done once you have confirmed your real position with your council.' },
        ] },
        { q: 'Why does it say "only if your building has a compliance schedule"?', a: [
          { text: 'Because that is what the law actually says, and stating it as an unconditional annual obligation for every marae would be wrong. Under the Building Act 2004 (sections 100–108), a council only issues a compliance schedule — and therefore only requires an annual BWOF — for a building that contains one or more "specified systems": things like a sprinkler system, a fire alarm, emergency lighting, a lift, or mechanical ventilation.' },
          { text: 'A single-storey building built only of timber framing, which describes most wharenui, typically has none of these systems and so has no compliance schedule and no BWOF requirement at all. MaraeHub cannot determine which is true for your building — only your council can. Confirm directly with them, and record what they tell you here.' },
        ] },
        { q: 'Will trustees actually be reminded when this is due?', a: 'Yes, if it actually applies to your building — this is an ordinary compliance item, so it uses the exact same email reminder mechanism as everything else in Compliance. Once it has a real due date set, MaraeHub emails the responsible trustee automatically starting 30 days before it\'s due (see Email Notifications). If your building has no compliance schedule, there is nothing to set a due date for, and that is the correct outcome, not a gap.' },
        { q: 'What do I still need to do myself?', a: [
          { text: 'Honestly, the most important thing MaraeHub cannot do for you — it is a real council determination, not something the system can work out.' },
          { items: [
            'Whether your building actually has a compliance schedule at all — confirm this directly with your local council, who issue it (if one exists) alongside your building consent.',
          ]},
          { text: 'MaraeHub gives you a structured place to record what your council tells you, track the real renewal date and responsible trustee, store the evidence, and get reminded — a record-keeping and reminder aid, not a compliance decision-maker. Using this system does not, on its own, tell you whether your marae\'s building needs a BWOF.' },
          { text: 'Everything else — the compliance item and its reminder — is already set up and genuinely working.' },
        ] },
      ]
    },
    {
      category: 'Getting Started',
      icon: '🚀',
      items: [
        { q: 'Do I need to refresh the page to get the latest version of MaraeHub?', a: 'No. MaraeHub updates itself. When a new version is available it refreshes quietly while you are not typing or in the middle of something, and never during Hui Mode or voice dictation. If you are busy, a small banner appears so you can update when you are ready.' },
        { q: 'It says it could not load my account. What do I do?', a: 'MaraeHub already tries a second time on its own. If you still see the message, tap Try again. If it keeps happening, sign out, sign in again, and let your administrator know.' },
        { q: 'I was given a temporary password. What happens when I sign in?', a: [
          { items: [
            'Sign in with your email and the temporary password. Press Show if you want to check what you typed.',
            'A page called "Choose your own password" opens. Type a new password (at least 8 characters) twice and press Set Password.',
            'You are taken into MaraeHub. From then on, use your own password. The temporary one stops working.',
          ]},
          { text: 'Stuck? Ask your admin trustee.' },
        ] },
        { q: 'I cannot sign in. What should I check?', a: [
          { items: [
            'Check your email address for typing mistakes or spaces.',
            'Press Show on the password box and check what you typed.',
            'Press "Forgot password?" and we will email you a link to choose a new one.',
            'Still stuck? Ask your admin trustee. They can reset your password in Settings.',
          ]},
        ] },
        { q: 'I forgot my password. What do I do?', a: [
          { items: [
            'On the sign-in page, click "Forgot password?", type your email address and press "Send Reset Link".',
            'Open the email called "Choose a new MaraeHub password" and tap the "Choose a new password" button. If it is not in your inbox, check your junk or spam folder.',
            'A page with a Continue button opens. Tap Continue yourself, then type your new password (at least 8 characters) twice and press Set Password. Press Show if you want to check what you typed.',
          ]},
          { text: 'The link works once. If it says it has expired, go back and ask for a new one. Please do not forward the email to anyone.' },
        ] },
        { q: 'Can I fold away the Getting Started list or the Ask box?', a: 'Yes. The Getting Started list in the side menu has a small ▲ / ▼ button next to "x of y" to fold it away and bring it back. ' + (TASK_CYCLE_HELP ? 'The "Ask a question" box on the ' + SCREEN_LABEL_HELP + ' page opens with its button and closes with Close.' : 'The "Ask a question" box on the Compliance screen has Hide / Show. MaraeHub remembers what you chose on that device, so on a phone and a computer you may need to choose on each.') },
        { q: 'What is the Marae Setup wizard?', a: 'When you first log in, MaraeHub guides you through a 5-step setup to configure your marae — name, location, iwi, hapū, and key details. This helps personalise your dashboard from day one.' },
        { q: 'What are the 5 setup steps?', a: [
          { items: [
            'Your Marae — name, location, iwi, hapū.',
            'Your Trustees — add trustee names and roles.',
            'Your Facilities — list your buildings and spaces.',
            'Your Contacts — key contacts for your marae.',
            'Review and confirm.',
          ]},
        ] },
        { q: 'Do I have to complete setup before using MaraeHub?', a: 'No — you can skip setup and explore on your own. You can return to complete it any time from Settings.' },
        { q: 'Can I change my marae details after setup?', a: 'Yes — go to Settings at any time to update your marae name, location, iwi, hapū, and other details.' },
        { q: 'What if I made a mistake during setup?', a: 'Go to Settings and update any field. Nothing is locked after setup is complete.' },
        { q: 'What should I do after setup is complete?', a: [
          { text: "Here's your recommended first week on MaraeHub." },
          { header: 'Day 1 — Get oriented', items: [
            'Go to Board View — this is your marae command centre.',
            'Check anything flagged — bookings, compliance, assets.',
            'Familiarise yourself with the left navigation menu.',
          ]},
          { header: 'Day 2 — Set up your core records', items: [
            'Go to Compliance — add your key compliance items (insurance, licenses, certificates).',
            'Go to Assets — add your main marae assets (buildings, vehicles, equipment).',
            'Go to Contacts — add your key contacts.',
          ]},
          { header: 'Day 3 — Run your first process', items: [
            'Go to Bookings — add your first booking or approve a pending one.',
            'Go to Finance — check the income record was created automatically.',
            'Go to Workflows — start a workflow if needed.',
          ]},
          { header: 'Invite your trustees', text: 'Go to Settings → Trustees and invite your other trustees to log in. The more trustees using MaraeHub, the more useful it becomes.' },
        ] },
      ]
    },
    {
      category: 'Goals & Reporting',
      icon: '🎯',
      items: [
        { q: 'What does Goals & Reporting do?', a: 'Goals & Reporting helps your committee track strategic goals and see progress automatically using data already stored in MaraeHub. It is not a task list — it is a governance and reporting tool that gives trustees a clear view of how the marae is tracking against its plans. You can set goals, link them to existing projects, compliance items and grants, and watch progress update automatically.' },
        { q: 'What are the Goal Categories?', a: [
          { items: [
            'Governance — committee structure, elections, handover.',
            'Compliance — WOFs, insurance, H&S, Civil Defence.',
            'Projects — capital works, renovation, infrastructure.',
            'Funding — grants, applications, income targets.',
            'Community — events, engagement, whānau.',
            'Assets — equipment, maintenance, vehicles.',
          ]},
          { text: 'Finance and Whakapapa categories are planned for a future release.' },
        ] },
        { q: 'How do I add a goal?', a: [
          { text: 'Go to the Goals tab and click "+ Add Goal".' },
          { items: [
            'Enter the goal name, description, and category',
            'Set a target date and assign a responsible trustee',
            'Optionally link the goal to related projects, compliance items, or grants — you can select multiple from each category using the chip selector',
          ]},
          { text: 'Progress will update automatically from linked data.' },
          { text: 'Set an initial progress percentage and status, then save.' },
        ] },
        { q: 'How do I use the Board Report?', a: 'Click the "📊 Board Report" toggle button at the top of the Goals tab to switch to the board report view. This shows all strategic goals in a summary table with a traffic light status indicator, progress percentage, category, status, target date, and responsible trustee — ready for reading out at a board meeting. Click "🎯 Manage Goals" to return to the goals management view.' },
        { q: 'What do the status options mean?', a: [
          { items: [
            'Not Started — the goal is in the planning phase and work has not begun.',
            'In Progress — the committee is actively working toward this goal.',
            'At Risk — progress has fallen behind schedule or faces an obstacle.',
            'Completed — the goal has been achieved.',
          ]},
        ] },
        { q: 'What do the traffic light colours mean in the Board Report?', a: [
          { items: [
            'Green (On Track) — the goal is progressing well and the target date is not at risk.',
            'Orange (At Risk) — the goal is flagged as at risk, or the target date is within 14 days.',
            'Red (Behind Schedule) — the target date has passed and the goal is not yet complete.',
            'Grey means the goal has not started and the target date is still in the future.',
          ]},
        ] },
        { q: 'Why does progress update automatically?', a: [
          { items: [
            "When you link a goal to a project, the project's progress percentage is used directly.",
            'When linked to a compliance item, the status (Compliant, Due Soon, Overdue) is converted to a progress score.',
            "When linked to a grant, the grant's stage (Researching through to Approved) is converted to a percentage.",
          ]},
          { text: 'This means trustees do not need to manually update every goal — MaraeHub does it for them.' },
        ] },
        ...(GOALS_BY_YEAR_HELP ? [
          { q: 'How do I see my goals by year?', a: 'On the Goals page, click “📆 By year”. Goals are grouped under the year of their target date, earliest year first, and goals with no target date go last under “No date yet”. It only changes how the list is shown. Click it again to go back.' },
        ] : []),
        ...(BOARD_EXPORT_HELP ? [
          { q: 'Can I print or copy the Board Report?', a: 'Yes. Open the “📊 Board Report” view, then click “🖨️ Download PDF” (it opens a print page so you can save it as a PDF) or “📋 Copy to paste” to copy plain text for an email or minutes. It lists each goal with its status, progress, target date and responsible person, built only from the goals already on the screen. If the print page does not open, allow pop-ups for this site.' },
        ] : []),
        { q: 'Who can see Goals & Reporting?', a: 'Trustees only. The community role cannot access this module. Goals & Reporting exists to keep the committee accountable and give every trustee visibility of progress — without anyone needing to manually chase updates.' },
      ]
    },
    {
      category: 'Grants',
      icon: '💰',
      items: [
        { q: 'How do I track a grant?', a: 'Go to the Grants tab and click "+ Add Grant". Enter the grant name, funder, amount, category, and deadline. As you progress, update the status to reflect where you are in the process. The KPI tiles at the top show your overall success rate, total approved funding, and any urgent upcoming deadlines.' },
        { q: 'What do the status options mean?', a: [
          { items: [
            'Researching — you are looking into whether to apply.',
            'In-Progress — you are actively writing the application.',
            'Submitted — the application has been sent and you are waiting for a decision.',
            'Approved or Declined — the outcome.',
            'Reporting — funding has been received and you are completing required progress reports.',
          ]},
        ] },
        { q: 'What is "Possible match"?', a: 'When you expand a grant, MaraeHub checks it against your Goals & Reporting goals and shows any it thinks might be related — based on an explicit tag, a matching category, or shared keywords. This is a suggestion to help you find the right goal faster, not an automatic link — it is not clickable, and no application is ever drafted from it until you choose a goal yourself.' },
        { q: 'What is "Draft Application (AI)"?', a: [
          { text: 'Once you have chosen which goal a grant application is for — using the dropdown in the expanded grant card, not just the "Possible match" suggestion above it — click "Draft Application (AI)" to generate a first-draft application letter using only the real information already recorded for that grant, that goal, and your marae.' },
          { text: 'It never invents facts. Anywhere it does not have real recorded information — a budget breakdown, your charity or IRD registration number, bank details, a track record — it inserts a bracketed placeholder such as [INSERT: charity registration number] instead of writing something that merely sounds plausible. It also never claims your marae is legally compliant, or that it can or cannot afford the project — those are judgement calls for trustees, not the AI.' },
          { text: 'This is always a first draft, never a finished application. Every draft ends with a reminder that a trustee must check every fact and fill in every placeholder before it is used anywhere. Nothing is saved automatically — copy it out and edit it yourself.' },
        ] },
        ...(GRANT_CHECKLIST_HELP ? [
          { q: 'What is the Application checklist?', a: [
            { text: 'In the Grants tracker, each grant has an Application checklist of the things funders usually ask to see, for example legal entity details, trustees, finances, quotes and insurance. Tick a row when you have it.' },
            { text: 'Each tick saves by itself. You will see “Saved ✓” when it has.' },
            { text: 'Lines that start “In MaraeHub:” show what your marae already holds in Documents, Compliance and Assets. They are facts only and never tick a row for you. If you hold something on paper or elsewhere, you can still tick the row.' },
            { text: 'Each row has a “Based on” line saying where it comes from. The checklist helps you get ready. It is not a promise that a funder will accept an application, so always check the funder’s own page.' },
          ] },
        ] : []),
      ]
    },
    {
      category: 'H&S Policy Generator',
      icon: '⛑️',
      items: [
        { q: 'What is the H&S Policy Generator?', a: 'A guided fill-in-the-blanks tool based on a real, board-approved Health and Safety Policy from an established iwi trust — includes the real Health and Safety at Work Act 2015 references and genuine tikanga Māori values (mātāpono), not generic placeholder text.' },
        { q: 'How do I use it?', a: [
          { items: [
            'Go to Documents and select the Health & Safety filter.',
            'Click "📝 Fill Out H&S Policy".',
            'Enter your organisation/marae name, policy adoption date, and review cycle (annually, biennially, or a custom cycle).',
            'Click Generate, then use your browser\'s Print dialog to save it as a PDF.',
          ]},
        ] },
        { q: 'What if our marae already has our own H&S Policy?', a: 'Use "+ Upload Document" instead — the same fill-out-vs-upload choice as the Charter.' },
        { q: 'What does the Review Cycle setting do?', a: 'It sets both the wording in the policy ("reviewed annually", "reviewed biennially", or your own custom cycle) and correctly calculates the next review date from your policy\'s actual adoption date — not a fixed default.' },
      ]
    },
    {
      category: 'How the Task Board Works',
      icon: '🔄',
      items: [
        { q: 'What is the closed loop system?', a: [
          { text: 'The Task Board is connected to every other module in MaraeHub.' },
          { header: 'When something is approaching its deadline or goes overdue, MaraeHub automatically creates a task in the Task Board for:', items: [
            'A compliance item',
            'A project due date',
            'A service reminder',
            'A meeting action',
            'A strategic goal',
            'A grant deadline',
          ]},
          { text: 'This means upcoming and overdue items from across the whole platform surface in one place, so nothing falls through the cracks.' },
        ] },
        { q: 'Which modules create tasks automatically?', a: [
          { header: 'Six modules feed into the Task Board automatically:', items: [
            'Compliance Tracker',
            'Projects',
            'Assets',
            'Minutes',
            'Goals',
            'Grants',
          ]},
          { text: 'Each module checks for upcoming and overdue items whenever you visit that tab and creates tasks if they do not already exist.' },
          { items: [
            'Compliance and Assets create tasks 30 days before a due date.',
            'Goals create tasks 14 days before a target date.',
            'Projects create tasks 7 days before a project due date.',
            'Meeting Actions and Grants already trigger before the deadline by default.',
          ]},
        ] },
        { q: 'What is the early warning system?', a: [
          { text: 'Before an item goes overdue, MaraeHub creates an UPCOMING task as an early warning. These are Medium priority and appear with an orange border in the Task Board.' },
          { items: [
            'Compliance items and asset service reminders get an UPCOMING task 30 days before their due date.',
            'Strategic goals get one 14 days before the target date.',
            'Projects get one 7 days before the project due date.',
          ]},
          { text: 'This gives trustees time to act before the deadline is missed.' },
        ] },
        { q: 'What happens when I complete an UPCOMING task?', a: [
          { text: 'Completing an UPCOMING task tells MaraeHub you are aware of the approaching deadline.' },
          { items: [
            'For compliance items, it records today as the last reviewed date.',
            'For other modules, the completion is the acknowledgment.',
          ]},
          { text: 'Importantly, the actual due date does not advance — the item is still due on the original date.' },
          { text: 'If the deadline passes without the item being renewed or updated, the UPCOMING task is automatically replaced by a red High-priority OVERDUE task.' },
        ] },
        { q: 'What happens when I complete an OVERDUE task?', a: [
          { text: 'Completing an OVERDUE task feeds back to the source module and resets it.' },
          { items: [
            'Completing a compliance OVERDUE task marks the item as done and advances its next due date by the renewal interval.',
            'Completing a service reminder OVERDUE task advances the reminder date by its recurrence interval.',
            'Completing a meeting action OVERDUE task marks that action as Completed in the Minutes tab.',
            'Completing a project OVERDUE task moves the project to Review status.',
            'Completing a goal OVERDUE task moves the goal to In Progress.',
          ]},
        ] },
        { q: 'What do the task title prefixes mean?', a: [
          { items: [
            '"UPCOMING:" means a deadline is approaching but has not yet passed — orange, Medium priority, and an early warning to act now.',
            '"OVERDUE:" means a compliance item is past its due date — red, High priority.',
            '"PROJECT:" means a project deadline has been missed.',
            '"SERVICE:" means an asset service reminder is overdue.',
            '"ACTION:" means a meeting action is overdue.',
            '"GOAL:" means a strategic goal is behind schedule.',
            '"GRANT:" means a grant deadline is within 14 days.',
          ]},
          { text: 'These prefixes tell the system which record to update when you complete the task.' },
        ] },
        { q: 'How do I move a task through the board?', a: 'Each task card has ← and → arrow buttons. Click → to move a task from Open → In Progress → Completed → Cancelled. You can also click the status pill in the centre of the card and choose any status directly. Tasks moved to Completed are time-stamped and the "Completed Today" tile on the Task Board updates instantly.' },
        { q: 'Can I also create tasks manually?', a: 'Yes. Click "+ Add Task" in the Task Board to create any task you like. Manual tasks are not linked to a source module — completing them does not update any other record. They are useful for one-off trustee to-dos that do not fit an existing module.' },
        { q: 'Where can I see all open tasks across modules?', a: 'The Board View has an "Open Tasks — by Source" section that groups all active tasks by their origin module, including a separate Upcoming group for early warning tasks. Each group shows the task titles and due dates, and links directly to the Task Board. The Board View alert strip also shows amber warnings for upcoming deadlines and red alerts for overdue items — these are kept separate so trustees can see at a glance what needs urgent action versus what just needs preparation.' },
      ]
    },
    {
      category: 'Incident Register',
      icon: '⚠️',
      items: [
        { q: 'What is the Incident Register?', a: 'The Incident Register records accidents, near misses, injuries, property damage, and complaints that occur at your marae. It is a legal requirement under the Health and Safety at Work Act 2015 for marae operating as PCBUs.' },
        { q: 'How do I record an incident?', a: [
          { items: [
            'Go to Incident Register in the left navigation.',
            'Click Add Incident.',
            'Record the incident type, date, location, description, persons involved, and severity.',
            'Record what immediate action was taken.',
            'Save — the incident is logged with a timestamp.',
          ]},
        ] },
        { q: 'Who can see the Incident Register?', a: 'Trustees only. Community members cannot access the Incident Register.' },
        { q: 'What severity levels are there?', a: [
          { items: ['Near Miss', 'Minor', 'Moderate', 'Serious', 'Critical'] },
          { text: 'Choose the level that best describes the outcome of the incident.' },
        ] },
        { q: 'Do we have to record every incident?', a: 'Yes — under HSWA 2015 marae must keep records of all workplace incidents. MaraeHub makes this simple and keeps your records safe and accessible for any audit or review.' },
      ]
    },
    {
      category: 'Interest Register',
      icon: '⚖️',
      items: [
        { q: 'What is the Interest Register?', a: [
          { text: 'The Interest Register is a formal record of every conflict of interest declared by trustees.' },
          { text: 'A conflict of interest happens when a trustee has a personal, financial, or family connection to a decision or contract the marae is considering — which means they may not be able to vote or advise on that matter impartially.' },
          { text: 'Recording these declarations is a requirement of good governance practice and expected under New Zealand law, including the principles that apply to charitable trusts and incorporated societies.' },
          { text: 'It shows that your committee is operating transparently and in the best interests of the marae, not individual trustees.' },
        ] },
        { q: 'When should a trustee declare an interest?', a: [
          { text: 'Declare an interest whenever you have a personal stake in something the committee is deciding.' },
          { header: 'Common examples:', items: [
            'A contractor being considered for marae work is your family member, friend, or your own business.',
            'A grant application would benefit an organisation you are involved with.',
            'A trustee is being paid for services and the committee is setting or reviewing that arrangement.',
            'A decision affects land or property you have a personal interest in.',
          ]},
          { text: 'The rule of thumb is: if you would benefit — or someone close to you would benefit — from the outcome of a committee decision, declare it.' },
          { text: 'It is always better to declare and step back than to stay silent and have it questioned later.' },
        ] },
        { q: 'How do I add a declaration to the Interest Register?', a: [
          { text: 'Go to the Minutes tab and open the Interest Register section, then click "+ Add Declaration".' },
          { header: 'Fill in:', items: [
            "The trustee's name",
            'The nature of the interest (what the conflict is and how it relates to the trustee)',
            'The date it was declared',
            'The meeting or decision it relates to',
          ]},
          { text: 'Save the declaration — it will appear in the register straight away with an Active status.' },
          { text: 'Once the matter has been fully resolved or the decision is complete, click "Resolve" to close it. Resolved declarations stay on the register permanently as a record — they do not disappear.' },
        ] },
        { q: 'Why does declaring an interest matter?', a: [
          { text: 'Declaring an interest protects individual trustees personally.' },
          { text: 'If a decision is ever challenged — by a beneficiary, an auditor, or the Māori Land Court — a properly kept Interest Register shows that your committee followed the right process.' },
          { text: 'It is exactly the kind of record the Māori Land Court looks for when assessing whether a trust has been managed properly.' },
          { text: 'It also protects the marae itself: decisions made without managing conflicts of interest can be overturned or create serious legal exposure.' },
          { text: 'Good governance is not just about making good decisions — it is about being able to show that you made them the right way.' },
        ] },
        { q: 'What should a trustee do after declaring an interest?', a: [
          { text: 'Once a declaration is made, the trustee with the conflict should step back from discussing and voting on that specific matter.' },
          { items: [
            'They can leave the room during that part of the meeting if needed.',
            'The committee then makes the decision without their involvement.',
            'Record in the meeting minutes that the trustee declared an interest and did not participate in the vote.',
          ]},
          { text: 'This protects everyone — the trustee, the other trustees, and the marae.' },
        ] },
      ]
    },
    {
      category: 'Marae Health Score',
      icon: '🌿',
      items: [
        { q: 'What is the Marae Health Score?', a: 'An automatic score out of 100 measuring your marae\'s governance and operational health across compliance, risk, tasks, finance and goals.' },
        { q: 'How is it calculated?', a: [
          { header: 'Five categories contribute:', items: [
            'Compliance (25pts)',
            'Risk (20pts)',
            'Tasks (20pts)',
            'Finance (20pts)',
            'Goals (15pts)',
          ]},
          { text: 'Each category only scores if enough data exists — you are never penalised for incomplete setup.' },
          { text: 'The score is proportionally scaled to 100 based on the categories that qualify.' },
          { text: 'For Compliance, only the items that have been assessed are scored. Items marked "Not yet assessed" are left out, not counted against you.' },
        ] },
        { q: 'What does "Partial score" mean, and what is "Not counted in this score"?', a: [
          { text: 'A high score can look like everything is fine when part of the picture is missing. So when something is left out, the ring turns amber and says "Partial score", and a "Not counted in this score" list under it says what is missing.' },
          { header: 'It can list things like:', items: [
            'Compliance items that are not yet assessed',
            'Finance, when there is not enough finance data yet',
            'Goals, when none has a target date yet',
            'Risk, when no risks are recorded yet',
            'Tasks, when fewer than 3 tasks are recorded',
            'Emergency Preparedness items that are overdue or not scheduled',
          ]},
          { text: 'The score itself is worked out the same way as before. The list only tells you what it does not cover. A full score with nothing listed means every category was counted.' },
        ] },
        { q: 'What do the colours mean?', a: [
          { items: [
            'Green (80+) = Strong',
            'Amber (60–79) = Developing',
            'Red (below 60) = Needs Attention',
          ]},
        ] },
        { q: 'How do I improve my score?', a: [
          { items: [
            'Complete your compliance items',
            'Resolve high-rated risks',
            'Keep tasks on schedule',
            'Maintain a financial surplus',
            'Set strategic goals',
          ]},
        ] },
        { q: 'How often does it update?', a: 'Automatically every time you load the Dashboard.' },
      ]
    },
    {
      category: 'Minutes',
      icon: '📝',
      items: [
        { q: 'How do I record a meeting?', a: [
          { text: 'Go to the Minutes tab and click "+ New Meeting".' },
          { header: 'Fill in:', items: [
            'Meeting title',
            'Date',
            'Type (Trustee Meeting, AGM, Special Meeting, etc)',
            'Chairperson',
            'Secretary',
            'Attendees',
          ]},
          { text: 'Click "Save Meeting" to create the record. You can then open the meeting to add resolutions and action items.' },
        ] },
        { q: 'What is Hui Mode?', a: [
          { text: 'A distraction-free, full-screen reference view for use during the hui itself — open a meeting and click "🎯 Hui Mode". It shows the meeting\'s existing minutes (if any have been recorded), every outstanding resolution, and every open action, in large, easy-to-read type meant to be glanced at across a room, not read up close at a desk.' },
          { text: 'It is deliberately read-only — nothing gets typed or recorded here. Real hui here are taken with rough notes during the meeting and formalised afterward using "Draft from Hui Notes" (see below), and Hui Mode is not designed to replace that — it is a reference for chairing the meeting, not a place to write the minutes. Use the "🔄 Refresh" button if something changes on another device while it is open, and "✕ Exit Hui Mode" to return to the normal screen.' },
        ] },
        { q: 'Can I dictate my rough notes instead of typing them?', a: [
          { text: 'Yes — click "🎤 Dictate" above the rough notes box when recording a meeting, and speak your notes instead of typing. Click "🔴 Stop Dictating" when you\'re done, or keep typing and dictating interchangeably in the same box.' },
          { text: 'Real, honest limitation: it works best in English and may not accurately transcribe te reo Māori, since it relies on your browser\'s built-in speech-recognition service rather than anything built by MaraeHub. It is available in Chrome, Edge, and Safari — the button shows as unavailable in browsers that do not support it, and typing directly always works as a fallback.' },
          { text: "Your voice is processed by your browser's own speech-recognition service, not sent to MaraeHub's servers — the same as any other website using this browser feature." },
        ] },
        { q: 'How do I close a resolution?', a: [
          { text: 'Board View lists resolutions that are still open under Decisions Required, with a "Review →" button that takes you to Minutes. To close one:' },
          { items: [
            'Open the meeting where it was passed.',
            'Click "Edit" on the resolution.',
            'Set the status to "Completed" (it has been done) or "Cancelled" (it will not go ahead), then save.',
          ]},
          { text: 'A resolution that is only marked Passed is not counted as waiting. Board View folds it away under "Show … passed resolutions not yet marked complete" so the real overdue items stand out. Nothing is hidden for good: press that line to see them. Every other status except Completed and Cancelled is still counted as open, so use Completed or Cancelled when you are finished with it.' },
        ] },
        ...(REPEAT_HELP_ON ? [
          { q: 'Can I add a meeting that repeats?', a: 'Yes. When you add a new meeting, use "Repeat" to choose every week, every 2 weeks or every month, then enter how many meetings in total (up to 12). MaraeHub creates one meeting for each date. You can then open, edit or delete each meeting on its own.' },
        ] : []),
        { q: 'How do I add a resolution?', a: [
          { text: 'Open a meeting from the Minutes tab and click the "Resolutions" section, then "+ Add Resolution".' },
          { header: 'Enter:', items: [
            'The resolution number',
            'A description of what was resolved',
            'The date it was passed',
          ]},
          { header: 'As progress is made, update the status:', items: [
            'Open',
            'In Progress',
            'Completed',
            'Cancelled',
          ]},
        ] },
        { q: 'Can I link a resolution to a supporting document?', a: 'Yes. When adding or editing a resolution, use the "Link to Existing Document" option to connect it to a document already in your Document Library — genuinely useful for real audits, since it records exactly what was decided against exactly what evidence, without needing to search Minutes and Documents separately to find the connection. The linked document shows as an "Evidence" note on the resolution, both here and in the Decision Register.' },
        { q: 'How do I assign an action?', a: [
          { text: 'Open a meeting and go to the "Actions" section, then click "+ Add Action".' },
          { items: [
            'Describe the action required',
            'Assign it to a trustee or community member using the dropdown',
            'Set a due date',
          ]},
          { text: 'Actions show as Open until marked complete — click "Edit" on any action to update its status.' },
        ] },
        ...(MINUTES_READER_HELP ? [
          { q: 'What is “Drop in minutes”?', a: [
            { text: 'On the Minutes screen, click “📥 Drop in minutes”, then drop in the minutes file or paste the minutes. MaraeHub reads the top of them to fill in the title, date and who was there. You check it, then it can suggest jobs, risks and decisions. Nothing is saved until you press Add Meeting.' },
            { text: 'Not for financial documents. The top of the minutes is sent to Anthropic’s Claude service to read the details, and only when you drop in a file or press the button.' },
          ] },
          { q: 'What does “Find risks, jobs and more in these minutes” do?', a: [
            { text: 'Open a meeting that has minutes, click Open on “🔎 Find risks, jobs and more in these minutes”, then press “🔎 Read these minutes”. The AI suggests. You tick what to keep. Nothing is saved until you press Save.' },
            { text: 'This sends the minutes text of that hui to Anthropic’s Claude service, and only when you press the button. Trustees who cannot save can still read the suggestions; only an administrator or the Secretary can save them.' },
          ] },
        ] : []),
      ]
    },
    {
      category: 'Multi-Entity Support',
      icon: '🏢',
      items: [
        { q: 'What is Multi-Entity Support?', a: 'If your marae has separate parts that need to stay genuinely private from each other — for example a kōhanga reo alongside the main trust — Entities let you keep their records apart. This is real database-level privacy, not just a screen filter: a Standard Trustee only sees an entity\'s records if they have been assigned to it.' },
        { q: 'How do I create an entity?', a: 'Go to Settings and open the Entities panel. Type a name into "Entity name..." and click "+ Add Entity". It appears in the list immediately, ready to tag records with.' },
        { q: 'How do I rename an entity?', a: 'In Settings → Entities, click "Edit" next to the entity, change the name, and click "Save".' },
        { q: 'How do I assign a trustee to an entity?', a: 'Go to Settings and open the Entity Assignments panel (Admin Trustees only). For each Standard Trustee, click the entity buttons to toggle their access on or off. Admin Trustees see every entity automatically and are not listed here — there is nothing to assign them.' },
        { q: 'How do I tag a record with an entity?', a: 'Every Add/Edit form that supports entities — Compliance, Risk Register, Finance, Assets, Documents, Bookings, and Minutes — has an Entity dropdown. It defaults to "— Shared (all entities) —", meaning every trustee can see it. Choose a specific entity to make that record private to trustees assigned to it.' },
        { q: 'Who can actually see an entity-tagged record?', a: 'Admin Trustees see everything, always. A Standard Trustee sees a record if it is Shared (the default), or if they have been assigned to the specific entity it is tagged with. This is enforced at the database level, not just hidden on screen.' },
        { q: 'Can I view just one entity\'s records without changing who can access them?', a: 'Yes. Most module pages and Board View have an entity dropdown near the top to switch your own view between "All Entities" and a specific one. This only changes what you are looking at — it does not change which trustees can access which records. That is controlled separately by tagging and Entity Assignments above.' },
      ]
    },
    {
      category: 'Posting to Facebook',
      icon: '📘',
      items: [
        { q: 'How do I share an event to Facebook?', a: 'Open Calendar, find your event, and click "📋 Copy to Facebook". This copies pre-formatted text to your clipboard. Open Facebook, create a new post, and paste. Done.' },
        { q: 'How do I share a notice to Facebook?', a: 'Open Notices, find your notice, and click "📋 Copy to Facebook". Paste into a new Facebook post.' },
        { q: 'Can I edit the text before posting?', a: 'Yes — once pasted into Facebook you can edit it before publishing.' },
      ]
    },
    {
      category: 'Privacy & Data',
      icon: '🔒',
      items: [
        { q: 'Where can I find information about how our marae data is protected?', a: 'Go to Settings and open the "Privacy & Data" section. This page gives a full plain-language explanation of how MaraeHub handles your marae\'s information — covering data ownership, your rights under the Privacy Act 2020, and what happens to your data if you ever leave the platform.' },
        { q: 'Who owns our marae\'s data?', a: 'Your marae owns its data. MaraeHub stores it securely on your behalf — but it belongs to you, not to us. The Privacy & Data page in Settings explains exactly what information is stored, how it is protected, and what rights your committee has over it.' },
        { q: 'What does the Privacy Act 2020 mean for our marae?', a: 'New Zealand\'s Privacy Act 2020 governs how personal information must be collected, stored, and used. The Privacy & Data page in Settings explains how MaraeHub complies with the Act and what this means in practice for trustees and community members whose information is held on the platform.' },
        { q: 'What happens to our data if we leave MaraeHub?', a: 'If your marae ever decides to leave MaraeHub, your data does not disappear or get retained without your consent. The Privacy & Data page in Settings explains the full process — including how to request an export of your records and what happens to stored data after an account is closed.' },
      ]
    },
    {
      category: 'Projects',
      icon: '📋',
      items: [
        { q: 'How do I add a new project?', a: 'Go to the Projects tab and click "+ Add Project". Fill in the project name, status, lead person, and due date. You can update the progress percentage as work gets done.' },
        { q: 'How do I add subtasks to a project?', a: 'Click on any project to open it, then click "+ Add Subtask". You can set a subtask name, assignee, due date, and priority. Tick subtasks off as they are completed — the project progress updates automatically.' },
        { q: 'How do I switch to board view?', a: 'In the Projects tab, look for the view toggle near the top right of the page. Click "Board" to switch to the kanban-style column view which organises projects by status: Planning, Active, Review, and Completed. Click "List" to return to the list view.' },
        { q: 'How do I move a project between columns?', a: 'In Board view, each project card has ← and → arrow buttons. Click → to advance the project to the next status column (e.g. Planning → Active → Review → Completed), or ← to move it back. You can also edit the project and change the status directly from the form.' },
      ]
    },
    {
      category: 'Recording a Meeting',
      icon: '📝',
      items: [
        { q: 'How does the meeting page work?', a: 'When you open a meeting in the Minutes tab, everything is on one page — meeting details, minutes, resolutions, and actions. There is no tab switching or separate screens to navigate. Scroll down to move between sections and add to any of them as the meeting progresses. Once you are done, all the information is saved together under that meeting record.' },
        { q: 'Do actions and resolutions connect to other modules automatically?', a: [
          { text: 'Yes — both connect automatically.' },
          { header: 'Actions', text: 'Any action item you add to a meeting appears straight away on the Task Board, assigned to the person you nominated and showing the due date you set. You do not need to create a separate task.' },
          { header: 'Resolutions', text: 'Any resolution you record in a meeting appears straight away in the Decision Register, where it can be searched and filtered across all meetings. You can also click "+ Add Action from this decision" on any resolution to create an action already linked back to it, so you do not have to re-type the decision into a separate action.' },
          { text: 'Neither connection requires any extra steps — it happens as soon as you save the action or resolution.' },
        ] },
      ]
    },
    {
      category: 'Risk Register',
      icon: '🛡️',
      items: [
        { q: 'What is the Risk Register?', a: 'The Risk Register is a formal record of every risk your marae has identified — from health and safety hazards to financial exposure, governance gaps, environmental risks, and reputational concerns. It gives trustees a single place to track what the risks are, who is responsible for managing them, and what controls are in place.' },
        { q: 'How do I add a risk?', a: [
          { text: 'Go to Risk Register in the main navigation and click "+ Add Risk".' },
          { items: [
            'Enter a description of the risk',
            'Select a category',
            'Optionally link it to a specific Asset, if the risk relates to one — a vehicle, building, or piece of equipment',
            'Set the likelihood and consequence using the dropdowns, and the risk rating will be calculated for you automatically',
            'Add the controls currently in place',
            'Assign an owner (the trustee responsible)',
            'Set a review date',
            'Save',
          ]},
          { text: 'If you link a risk to an asset, it shows a 🔧 tag with the asset\'s name in the Risk Register list, so you can see at a glance which risks are tied to a specific asset.' },
        ] },
        { q: 'Can a risk be created automatically from a Compliance item?', a: 'Yes. If Compliance suggests creating a risk for an overdue Emergency Preparedness item and you click "Create Risk", the Risk Register opens with a new risk already started — the description and entity carried across, with a note showing which compliance item it came from. You still choose the category, likelihood, and consequence yourself before saving, the same as adding any other risk.' },
        { q: 'What is the "Start Plan" suggestion I sometimes see on a risk?', a: 'If a risk is High-rated, still Open, and is either a Health & Safety risk or linked to a specific asset, MaraeHub may suggest starting a Risk Remediation Plan — a 5-step workflow (Inspect and assess, Get quotes, Decide, Schedule the work, Record the outcome) covering the whole response process. Click "Start Plan" to begin it in the Workflows tab, or "Not now" to dismiss the suggestion for at least 7 days. It reappears if the risk is still open and no plan has been completed for it.' },
        { q: 'How is the risk rating calculated?', a: [
          { text: 'MaraeHub calculates the rating automatically from the likelihood and consequence you select — you do not need to work it out yourself.' },
          { items: [
            'If either likelihood or consequence is High, the rating is High.',
            'If both are Low, the rating is Low.',
            'Any other combination gives a Medium rating.',
          ]},
          { text: 'The rating is shown as a colour-coded pill: red for High, amber for Medium, green for Low.' },
        ] },
        { q: 'What appears on Board View?', a: 'Any High-rated risk with a status of Open or Being Managed will surface automatically in Board View so trustees see it at every meeting without having to open the Risk Register tab. A red alert will also appear in the alert strip at the top of Board View if high-rated open risks exist.' },
        { q: 'Who can see the Risk Register?', a: 'Trustees only. Community members cannot access the Risk Register. This is intentional — risk management is a governance responsibility and the register may contain sensitive information about the marae\'s financial, legal, or operational exposure.' },
        { q: 'How often should we review our risks?', a: 'Set a review date for each risk when you add it — at minimum, review high-rated risks quarterly and lower-rated risks annually. Use the owner field to make sure every risk has a named trustee responsible for monitoring it. The Board View will surface open high-rated risks at every meeting as a prompt to review.' },
      ]
    },
    {
      category: 'Settings',
      icon: '⚙️',
      items: [
        { q: 'How do I change the marae name?', a: 'Go to the Settings tab. You can update the marae name, location, iwi, hapū, and contact details. Click "Save Settings" and the name will update across the whole platform immediately.' },
        { q: 'Can I add multiple checklist items at once?', a: 'Yes — go to Settings and open the Exit Checklist Template section. If you paste text containing more than one line into the "Add an item, or paste multiple lines at once" field, MaraeHub automatically splits it into separate checklist items instead of adding it as one long item. Pasting or typing a single line still works as before.' },
      ]
    },
    {
      category: 'Google Calendar',
      icon: '📅',
      items: [
        { q: 'What does connecting Google Calendar do?', a: 'It lets you add a specific hui date to your own personal Google Calendar with one click, from the meeting detail page in Minutes. This is a personal connection — every trustee connects their own Google account individually, and nothing is shared between trustees\' calendars.' },
        { q: 'How do I connect my Google Calendar?', a: 'Go to Settings and find the Google Calendar section. Click "Connect Google Calendar" and sign in with your Google account when prompted. Once connected, your Google email address is shown in Settings.' },
        { q: 'How do I add a hui to my calendar?', a: 'Open the meeting in the Minutes tab and click "📅 Add to my Google Calendar" near the top of the page. This button only appears once you have connected your Google account. Clicking it again after the meeting date changes updates the same calendar event rather than creating a duplicate.' },
        { q: 'Does this sync automatically, or do I have to do it myself?', a: 'You choose, meeting by meeting. MaraeHub does not automatically push every meeting to every connected trustee\'s calendar — nothing appears on your personal calendar without you clicking the button yourself.' },
        { q: 'How do I disconnect?', a: 'Go to Settings → Google Calendar and click "Disconnect". Hui dates already added to your calendar stay there — disconnecting only stops future syncing until you reconnect.' },
      ]
    },
    {
      category: 'Smart Suggestions',
      icon: '💡',
      items: [
        { q: 'What are Smart Suggestions?', a: 'Smart Suggestions are prompts that appear automatically when MaraeHub detects that a workflow might be relevant to something happening on your marae. Instead of having to remember to start a workflow yourself, the system notices a trigger — like a service reminder becoming due, a booking being approved, or a trustee flagging a booking as commercial or external hire — and offers to start the matching workflow for you. The Facility Hire Agreement workflow is one example that can be triggered this way.' },
        { q: 'When does a service reminder suggest a workflow?', a: 'When an asset service reminder becomes due, MaraeHub checks whether a matching workflow template exists. If one is found — for example, a Heat Pump Service reminder triggers the Heat Pump Service template, or a Building Maintenance and Repair reminder triggers the matching maintenance workflow — a suggestion will appear prompting you to start that workflow. You can accept the suggestion to launch the workflow immediately, or dismiss it if you want to handle it another way.' },
        { q: 'How does the Facility Hire Agreement workflow get triggered?', a: 'When a trustee approves a booking, they are given the option to flag it as a commercial hire or external hire. If that flag is set, MaraeHub automatically suggests starting the Facility Hire Agreement workflow for that booking. The workflow is pre-linked to the booking so all the relevant details are carried through. This ensures the right paperwork and sign-off process is followed every time the marae is hired out for external or commercial purposes.' },
      ]
    },
    {
      category: 'Status Colours',
      icon: '🟢',
      items: [
        { q: 'What do the green, orange, red, and grey colours mean?', a: [
          { text: 'Across MaraeHub, status colours follow a consistent traffic-light system.' },
          { items: [
            'Green means everything is current and no action is needed.',
            'Orange means something is approaching a deadline or needs attention soon.',
            'Red means something is overdue or has missed a deadline and requires immediate action.',
            'Grey means an item has not been started or has no due date set yet.',
          ]},
        ] },
        { q: 'What does green mean in each module?', a: [
          { items: [
            'Compliance: item is up to date with no upcoming deadline within 30 days.',
            'Goals: goal is on track with the target date still safely ahead.',
            'Booking: booking has been approved.',
            'Task: task is in the Completed column.',
            'Asset: no overdue service reminders.',
            'Grant: grant has been approved.',
          ]},
        ] },
        { q: 'What does orange mean in each module?', a: [
          { items: [
            'Compliance: item is due within 30 days — schedule a renewal soon.',
            'Goals: goal is flagged as At Risk, or the target date is within 14 days.',
            'Booking: booking is pending and awaiting committee review.',
            'Task: task is In Progress.',
            'Grant: deadline is within 14 days and the application is still active.',
            'Alert strip: amber alerts in Board View are warnings that need attention but are not yet overdue.',
          ]},
        ] },
        { q: 'What does red mean in each module?', a: [
          { items: [
            'Compliance: item is past its due date and requires immediate action.',
            'Goals: goal is behind schedule — the target date has passed and it is not complete.',
            'Task: task is flagged as Overdue — it has a due date that has passed.',
            'Booking: booking has been declined.',
            'Alert strip: red alerts in Board View require action before the next meeting.',
            'Emergency Preparedness items that are overdue or unscheduled always appear in deep red at the very top of the Board View.',
          ]},
        ] },
        { q: 'What does grey mean?', a: [
          { text: 'Grey means an item exists but has no due date set, or work has not yet started.' },
          { items: [
            'In Goals, a grey traffic light means the goal is Not Started and the target date is still in the future.',
            'In Compliance, grey (Not Set) means no due date has been recorded for that item yet — you should add one.',
          ]},
          { text: 'Grey is not an emergency but it is a gap worth filling.' },
        ] },
        { q: 'Where do the priority colours on Task cards come from?', a: [
          { text: 'Task cards have a coloured left border based on their priority.' },
          { items: [
            'A red left border means High priority.',
            'An amber left border means Medium priority.',
            'A green left border means Low priority.',
          ]},
          { text: 'This is separate from the status colour — a Low-priority task can still be overdue (shown with a red OVERDUE badge and red date text).' },
        ] },
      ]
    },
    {
      category: 'Tasks',
      icon: '✅',
      items: [
        { q: 'How do I add a task?', a: [
          { text: 'Go to the Tasks tab and click "+ Add Task".' },
          { header: 'Enter:', items: [
            'A title',
            'Optional description',
            'Assign it to someone from the dropdown',
            'Set a due date',
            'Choose a priority — High, Medium, or Low',
          ]},
          { text: 'New tasks start in the Open column.' },
          { items: [
            'High priority tasks show a red left border',
            'Medium is amber',
            'Low is green',
          ]},
          { text: 'Overdue tasks are flagged with a red OVERDUE label.' },
        ] },
        { q: 'How do I move a task between columns?', a: 'Each task card has ← and → arrow buttons at the bottom. Click → to move the task forward through the columns: Open → In Progress → Completed → Cancelled. Click ← to move it back. Tasks moved into Completed are automatically time-stamped, which updates the "Completed Today" KPI tile.' },
        { q: 'What is the Task Archive?', a: 'When the Completed column contains more than 50 tasks, older completed tasks are automatically moved to a collapsible Archive section below the kanban board. The Completed column always shows the 50 most recent completed tasks. Click "📦 Completed Task Archive" at the bottom of the Tasks tab to expand the archive and view or reopen older tasks.' },
      ]
    },
    {
      category: 'Trustee Permissions',
      icon: '🔑',
      items: [
        { q: 'What are the two trustee permission levels?', a: 'There are two levels: Standard Trustee and Admin Trustee. Standard Trustees can view and edit all modules but have restricted access to certain actions. Admin Trustees have full access to everything on the platform.' },
        { q: 'Which modules can every trustee access, regardless of permission level?', a: [
          { header: 'Every trustee — Standard or Admin — has full access to:', items: [
            'Assets',
            'Compliance',
            'Tasks',
            'Workflows',
            'Goals',
            'Grants',
            'Projects',
            'Documents',
            'Contacts',
            'Minutes',
            'Calendar',
            'The Noticeboard',
          ]},
          { text: 'In all of these modules, every trustee can view, create, and edit records. Permission level does not affect access to any of these areas.' },
        ] },
        { q: 'What can only Admin trustees do?', a: [
          { text: 'Admin trustees have three areas of exclusive access that Standard trustees cannot use.' },
          { header: 'Finance', text: 'Standard trustees cannot view the Finance module at all. If they navigate to it, they will see a locked screen explaining that Finance is restricted to Admin trustees.' },
          { header: 'Booking approval', text: 'Only Admin trustees can approve, decline, or delete bookings. Standard trustees can view booking requests but cannot take action on them.' },
          { header: 'Trustee management', text: "Only Admin trustees can invite new trustees to the platform or change anyone's permission level in Settings." },
        ] },
        { q: 'I\'m a Standard trustee and I need to do something only an Admin can do. What should I do?', a: 'Ask one of your marae\'s Admin trustees for help. Admin trustees can approve bookings, access the Finance module, and manage trustee permissions on your behalf. If you are not sure who the Admin trustees are, check with whoever set up your marae\'s MaraeHub account.' },
        { q: 'What can a Standard Trustee do?', a: [
          { header: 'Standard Trustees can view and edit all modules:', items: [
            'Bookings',
            'Minutes',
            'Projects',
            'Assets',
            'Compliance',
            'Goals',
            'Grants',
            'Tasks',
            'Contacts',
            'Documents',
            'Notices',
          ]},
          { text: 'They cannot approve or decline bookings, access the Finance module, or change trustee permission levels.' },
          { text: 'If they click on Finance they will see a locked screen with instructions to contact their Admin Trustee.' },
        ] },
        { q: 'What can an Admin Trustee do?', a: [
          { text: 'Admin Trustees have full access to everything.' },
          { items: [
            'Approve and decline bookings',
            'Access the Finance module',
            "Manage other trustees' permission levels (upgrading Standard to Admin or downgrading Admin to Standard)",
            'Invite new trustees by email directly from Settings',
          ]},
        ] },
        { q: 'How do I know what my permission level is?', a: 'Admin Trustees can see a "Trustee Permissions" section at the bottom of the Settings tab. If you open Settings and do not see that section, you are a Standard Trustee. You can also check with your Admin Trustee to confirm your level.' },
        { q: 'How do I invite a new trustee?', a: [
          { text: 'Go to Settings → Trustee Permissions (Admin Trustees only).' },
          { items: [
            'At the top of that section there is an email input field.',
            'Enter the new trustee\'s email address and click "✉ Invite Trustee".',
          ]},
          { text: 'MaraeHub will send them a magic link by email — they click the link and land directly on the Trustee Dashboard, ready to use the platform. No passwords to set, no Supabase dashboard needed.' },
        ] },
        { q: 'How do I add a trustee who has no account yet?', a: [
          { text: 'Admin trustees only. Go to Settings → Trustee Permissions.' },
          { items: [
            'Under "Add Trustee Directly", type their name and email.',
            'Press "+ Create Trustee Account".',
            'Press "📋 Copy message". It copies a short message with the app address, their email and the temporary password. Send it by text or give it in person. Please do not email it.',
            'They sign in with it, then choose their own password.',
          ]},
        ] },
        { q: 'A trustee cannot sign in. What do I do?', a: [
          { text: 'Admin trustees only. Go to Settings → Trustee Permissions.' },
          { items: [
            'Find their name and press "🔑 Reset Password".',
            'Type a password for them, or leave it blank to get one made for you. Press "Set Password".',
            'Press "📋 Copy message" and send it to them by text, or give it in person.',
          ]},
          { text: 'They will choose their own password the next time they sign in. They can also press "Forgot password?" on the sign-in page. An email with a reset link is sent to them.' },
        ] },
        { q: 'How do I change a trustee\'s permission level?', a: [
          { text: 'Go to Settings → Trustee Permissions (Admin Trustees only).' },
          { text: 'Each trustee in the list has two buttons — "Standard" and "Admin". The highlighted button shows their current level. Click the other button to change them.' },
          { text: 'For example, if a trustee is currently Standard and you click "Admin", they immediately get full access.' },
          { text: 'The change takes effect the next time they navigate to a new page or refresh.' },
        ] },
        { q: 'What does the "Ban" button do?', a: [
          { text: 'The "Ban" button opens an offboarding step, then blocks that trustee from logging in to MaraeHub once you confirm.' },
          { items: [
            'Only Admin Trustees can use this — Standard Trustees do not see the button.',
            'Before the ban is confirmed, MaraeHub first shows every open item currently assigned to that trustee across Compliance, Tasks, Risk Register, Service Reminders, Minutes, and Goals — if there are none, this step is skipped automatically.',
            'It is reversible, not a permanent delete — the account is suspended, not removed.',
            'The banned trustee remains listed on any historical records — minutes, resolutions, feedback, and anything else they created stays exactly as it was.',
          ]},
          { text: 'Use this if a trustee has left the marae or should no longer have access, but the name needs to stay on past records for accountability.' },
        ] },
        { q: 'What happens to a departing trustee\'s open items?', a: [
          { text: 'Click "Ban" next to their name in Settings → Trustee Permissions. If they have any open items, MaraeHub lists all of them before the ban goes ahead.' },
          { items: [
            'Choose another trustee from the "Reassign these items to" dropdown, then click the "Reassign" button below it (it shows how many items will move) — every listed item is updated to the new person in one action.',
            'Or leave it blank and confirm the ban anyway — reassignment is optional, not required, in case those items are already being handled another way.',
          ]},
          { text: 'This closes the gap where a departing trustee\'s open items used to just sit there, still assigned to someone who can no longer act on them.' },
        ] },
        { q: 'What is the Handover Pack?', a: [
          { text: 'A printable summary for a trustee who is stepping down — whether or not they are being banned. Click "Handover pack" next to any trustee\'s name in Settings → Trustee Permissions to generate it.' },
          { items: [
            'Every open item currently assigned to them, across the same six modules as the reassignment list.',
            'Every resolution they are linked to through a meeting action, most recent first — real decisions they were involved in, not just currently open items.',
            'A free-text notes field for anything the incoming trustee needs to know that MaraeHub cannot pull from the data itself.',
          ]},
          { text: 'Click "🖨️ Print / Save as PDF" to produce the document. Notes are not saved anywhere — the pack is generated fresh each time from current data, so print or save it before closing the window if you want to keep a copy.' },
        ] },
        { q: 'Can an Admin Trustee demote themselves?', a: 'Only if there is at least one other Admin Trustee on the platform. If you are the only Admin, MaraeHub will block the demotion and show a message asking you to promote another trustee first. This prevents the platform from being left with no Admin Trustee.' },
        { q: 'What happens when a new trustee accepts an invite?', a: 'When an invited trustee clicks the magic link in their email, they are taken directly to the MaraeHub Trustee Dashboard. Their account is pre-set as a Standard Trustee. An Admin Trustee can then go to Settings → Trustee Permissions to upgrade them to Admin if needed.' },
        { q: 'Who is automatically set as Admin Trustee?', a: 'The first trustee account created for a marae is automatically set as Admin Trustee. All subsequent trustees start as Standard Trustees and can be upgraded by any existing Admin.' },
      ]
    },
    {
      category: 'Workflows',
      icon: '⚙️',
      items: [
        { q: 'What is the Workflows tab?', a: 'Workflows is a step-by-step task engine for managing recurring marae processes. Instead of creating tasks from scratch each time, you pick a pre-built template, give the workflow a name, and click Start — MaraeHub automatically creates all the tasks in the right order and tracks progress for you.' },
        { q: 'Where do I find it?', a: 'Go to the main navigation and click Operations. Workflows is listed in that group alongside Bookings, Calendar, Notices, and Contacts.' },
        { q: 'How do I start a workflow?', a: [
          { items: [
            'In the Workflows tab, use the dropdown under "Start New Workflow" to pick a template — for example, Tangihanga Preparation or Marae Insurance Renewal.',
            'Once a template is selected, a name field will appear.',
            'Type a name for this specific run (e.g. "Hēni Smith Tangihanga — July 2026"), then click Start Workflow.',
          ]},
          { text: 'All tasks are created immediately and appear in the Active Workflows panel and in the Tasks tab.' },
        ] },
        { q: 'How many templates are available?', a: [
          { header: 'MaraeHub currently includes 18 built-in templates covering five areas:', items: [
            'Governance (trustee meetings, AGM preparation, trustee onboarding)',
            'Compliance (insurance renewal, fire safety, WOF review)',
            'Maintenance (building inspection, equipment servicing)',
            'Operations (tangihanga preparation, contractor vetting, event setup, Facility Hire Agreement)',
            'Funding (grant application, funding report)',
          ]},
          { text: 'The most recent addition is the Marae Emergency Readiness Starter Pack, which covers insurance, first aid kit checks, generator testing, water supply inspection, fire safety, and Civil Defence registration.' },
          { text: 'More templates will be added in future releases.' },
        ] },
        { q: 'How do I track progress?', a: 'The Active Workflows section shows all currently running workflows with a progress bar and the next incomplete task highlighted. As you complete tasks in the Tasks tab, the progress bar updates automatically. When all tasks in a workflow are completed, the workflow is marked as complete and moves out of the Active Workflows view.' },
        { q: 'Do workflow tasks appear in the Task Board?', a: 'Yes. Every task created by a workflow appears in the Tasks tab alongside your other open tasks. Workflow tasks are labelled with the workflow name so you can tell them apart. Complete them from the Task Board as normal — the workflow progress updates automatically each time a step is ticked off.' },
        { q: 'Can I create my own workflow templates?', a: 'Custom templates are planned for a future release. For now, all 15 templates are built in and pre-loaded. If you need a template added, use the Feedback button to request it.' },
        { q: 'Do workflows show where they came from?', a: 'Yes. Every active workflow displays a source record link so you can always trace it back to its origin. For example, a Facility Hire Agreement workflow will show the booking it was started from, and a maintenance workflow started from an asset service reminder will link back to that asset. Click the link on the workflow card to jump straight to the source record.' },
        { q: 'How do workflow tasks appear on the Task Board?', a: 'Workflow tasks use a parent and subtask structure to keep the Task Board tidy. Each workflow appears as a single parent task card on the board — the workflow name and overall progress are shown on that card. The individual steps inside the workflow appear as subtasks underneath, expandable from the card. This means a 10-step workflow takes up one card on the board instead of ten, so the board stays readable no matter how many workflows are running.' },
        { q: 'Can I edit or reorder steps in a workflow template?', a: [
          { text: 'Yes. Go to the Workflows tab and click "Manage Templates".' },
          { header: 'From there you can:', items: [
            'Open any template and reorder its steps by dragging them up or down',
            'Edit the name or description of any step',
            'Add a new step at any point in the sequence',
            'Delete a step you do not need',
          ]},
          { text: 'Changes to a template apply to future workflows started from that template — they do not affect workflows already in progress.' },
        ] },
      ]
    },
    {
      category: 'Top Priorities',
      icon: '💡',
      items: [
        { q: 'What is the Top Priorities panel?', a: 'A rule-based summary at the top of Board View, above Compliance, showing up to 3 of the most important things needing attention right now — drawn from across the whole platform: Risk Register, Meeting Actions, Service Reminders, Finance, Compliance, Goals, Tasks, Assets, Workflows, Bookings, and more.' },
        { q: 'What do the red, amber, and green markers mean?', a: [
          { header: 'Red means it needs immediate attention, for example:', items: [
            'A meeting action or service reminder overdue by more than 7 days',
            'A high-rated risk whose review date has passed',
            'Emergency preparedness items overdue or not scheduled',
            'A critical-condition asset',
          ]},
          { header: 'Amber means it is flagged but less time-critical, for example:', items: [
            'A meeting action or service reminder overdue by 7 days or less',
            'Finance running a deficit this year — Finance never escalates to red',
            'Compliance items or grants due soon',
          ]},
          { header: 'Green (at most one shown) is good news, for example:', items: [
            'All strategic goals on track',
            'All compliance obligations up to date',
          ]},
        ] },
        { q: 'How are the 3 items chosen?', a: 'All red items are ranked above all amber items, with at most one green "good news" item at the end. Click "+N more priorities" to see everything else.' },
        { q: 'What does "No owner assigned" mean?', a: 'On items drawn from Risk, Meeting Actions, Service Reminders, and Finance, it means the underlying record has no responsible person set. Click "Assign →" to jump straight to that record and set one. Other items do not carry an owner.' },
        { q: 'What happened to the "Focus This Week" card?', a: 'It has been merged into Top Priorities — the same ranked risk, action, reminder, and finance items now appear here alongside everything else, instead of in a separate card.' },
        { q: 'What happens when nothing needs attention?', a: 'The panel shows "✅ All clear this week — Nothing urgent needs your attention right now — great governance" in place of the list.' },
      ]
    },
    {
      category: 'Full & Short Text Views',
      icon: '📖',
      items: [
        { q: 'What do the "Show full X" toggles do?', a: 'Some Board View sections — Community Feedback, Decisions Required, and Risk Register — show a shortened version of longer text by default, so the page stays scannable. Each section has a "Show full X" link next to its title that expands every item in that section at once. Click it again ("Show shorter X") to collapse back to summaries.' },
        { q: 'Why does MaraeHub shorten text by default?', a: 'Different trustees want different things from Board View — some want a quick, scannable summary they can glance at during a meeting, others want the full detail without extra clicks. Showing summaries by default with a one-click expand lets each trustee choose, rather than forcing everyone into the same view.' },
        { q: 'Where do these section-wide toggles appear?', a: [
          { items: [
            'Community Feedback — "Show full comments" / "Show shorter comments", next to the section title. Expands every comment at once.',
            'Decisions Required — "Show full actions" / "Show shorter actions". Expands every overdue meeting action\'s description.',
            'Risk Register (on Board View) — "Show full risks" / "Show shorter risks". Expands every High-rated open risk\'s description.',
          ]},
        ] },
        { q: 'What is "Read more" on an individual Community Feedback comment?', a: 'Separate from the section-wide toggle above — any single comment longer than 150 characters gets its own "Read more" link, so you can expand just that one comment without expanding every comment in the section. Click "Show less" to collapse it again. This per-comment link disappears once "Show full comments" is switched on for the whole section, since everything is already expanded at that point.' },
        { q: 'Do these choices get remembered?', a: 'No — they reset every time Board View reloads. This is a display preference for the page you are currently looking at, not a saved setting.' },
      ]
    },
  ],
  community: [
    {
      category: 'Booking',
      icon: '📅',
      items: [
        { q: 'How do I book the marae?', a: [
          { text: 'Click "Book the Marae" in the top navigation.' },
          { header: 'Follow the 3 steps:', items: [
            'Choose your occasion type',
            'Select your dates and number of guests',
            'Fill in your details and submit',
          ]},
          { text: 'The committee will review and confirm within 2-3 working days.' },
        ] },
        { q: 'How do I know if my booking is confirmed?', a: 'Go to "My Bookings" to check the status of your request. It will show as Pending while the committee reviews it, then Approved or Declined once they decide.' },
        { q: 'What if my dates are not available?', a: 'If you select dates that are already booked or blocked, you will see a message saying the marae is not available. Try selecting different dates — the calendar shows which dates are taken.' },
        { q: 'How do I leave feedback on a booking?', a: 'After your booking date has passed, go to "My Bookings" and click "Leave Feedback" on the completed booking. Rate the overall experience, cleanliness, and facilities out of 5 stars, and add any comments you\'d like to share. Your feedback helps the committee improve the marae for the whole community.' },
      ]
    },
    {
      category: 'Calendar',
      icon: '🗓️',
      items: [
        { q: 'How do I see when the marae is available?', a: [
          { text: 'Go to the Calendar tab.' },
          { items: [
            'Green dates have approved bookings',
            'Red dates are blocked by the committee',
            'White dates are available',
          ]},
          { text: 'Use the arrows to navigate between months.' },
        ] },
      ]
    },
    {
      category: 'Noticeboard',
      icon: '📢',
      items: [
        { q: 'Where do I see announcements?', a: [
          { text: 'Go to the Noticeboard tab. The committee posts notices here about upcoming events, closures, maintenance, and other important information.' },
          { header: 'You can filter by category:', items: ['Urgent', 'Event', 'General', 'Maintenance'] },
        ] },
      ]
    },
  ]
};

function getSearchableText(a) {
  if (typeof a === 'string') return a;
  return a.map(block => [block.header, block.text, ...(block.items || [])].filter(Boolean).join(' ')).join(' ');
}

function renderAnswer(a) {
  if (typeof a === 'string') return a;
  return a.map((block, i) => (
    <div key={i} style={{ marginBottom: i < a.length - 1 ? 12 : 0 }}>
      {block.header && (
        <div style={{ fontWeight: 700, color: 'var(--text1)', marginBottom: 4 }}>{block.header}</div>
      )}
      {block.text && <div>{block.text}</div>}
      {block.items && (
        <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
          {block.items.map((it, j) => <li key={j} style={{ marginBottom: 3 }}>{it}</li>)}
        </ul>
      )}
    </div>
  ));
}

export default function HelpMenu({ role }) {
  const [open, setOpen] = useState(false);
  const [openItem, setOpenItem] = useState(null);
  const [search, setSearch] = useState('');

  const topics = HELP_TOPICS[role] || HELP_TOPICS.community;

  const filteredTopics = search.trim()
    ? topics.map(cat => ({
        ...cat,
        items: cat.items.filter(item =>
          item.q.toLowerCase().includes(search.toLowerCase()) ||
          getSearchableText(item.a).toLowerCase().includes(search.toLowerCase())
        )
      })).filter(cat => cat.items.length > 0)
    : topics;

  return (
    <>
      {/* HELP BUTTON */}
      <button
        onClick={() => setOpen(true)}
        style={{
          position: 'fixed', bottom: 24, left: 24, zIndex: 500,
          background: '#fff', color: 'var(--brand)',
          border: '2px solid var(--brand)', borderRadius: 50, padding: '12px 20px',
          fontSize: 13, fontWeight: 600, cursor: 'pointer',
          boxShadow: '0 4px 16px rgba(26,74,58,0.15)',
          fontFamily: 'DM Sans, sans-serif',
          display: 'flex', alignItems: 'center', gap: 8,
        }}>
        ❓ Help
      </button>

      {/* PANEL */}
      {open && (
        <div
          onClick={e => e.target === e.currentTarget && setOpen(false)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
            display: 'flex', alignItems: 'stretch', justifyContent: 'flex-start',
            zIndex: 1000,
          }}>
          <div style={{
            background: '#fff', width: '100%', maxWidth: 440,
            overflowY: 'auto', display: 'flex', flexDirection: 'column',
          }}>
            {/* HEADER */}
            <div style={{ background: 'var(--brand)', padding: '20px 24px', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <div style={{ fontFamily: 'Playfair Display, serif', fontSize: 20, fontWeight: 600, color: '#fff' }}>Help Centre</div>
                <button onClick={() => setOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 20, color: 'rgba(255,255,255,0.7)' }}>✕</button>
              </div>
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search for help..."
                style={{
                  width: '100%', padding: '10px 14px',
                  border: 'none', borderRadius: 8,
                  fontSize: 13, fontFamily: 'DM Sans, sans-serif',
                  background: 'rgba(255,255,255,0.15)', color: '#fff',
                }}
              />
            </div>

            {/* TOPICS */}
            <div style={{ padding: '16px 24px', flex: 1 }}>
              {filteredTopics.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text3)' }}>
                  <div style={{ fontSize: 32, marginBottom: 12 }}>🔍</div>
                  <div>No results found — try a different search term</div>
                </div>
              ) : filteredTopics.map(cat => (
                <div key={cat.category} style={{ marginBottom: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <span style={{ fontSize: 16 }}>{cat.icon}</span>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--brand)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{cat.category}</div>
                  </div>
                  {cat.items.map((item, i) => {
                    const key = `${cat.category}-${i}`;
                    const isOpen = openItem === key;
                    return (
                      <div key={i} style={{ marginBottom: 6, border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
                        <div
                          onClick={() => setOpenItem(isOpen ? null : key)}
                          style={{
                            padding: '12px 14px', cursor: 'pointer',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                            background: isOpen ? '#eaf4f0' : 'var(--surface2)',
                          }}>
                          <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text1)', flex: 1, paddingRight: 8 }}>{item.q}</div>
                          <div style={{ fontSize: 16, color: 'var(--text3)', flexShrink: 0 }}>{isOpen ? '▲' : '▼'}</div>
                        </div>
                        {isOpen && (
                          <div style={{ padding: '12px 14px', background: '#fff', borderTop: '1px solid var(--border)', fontSize: 13, color: 'var(--text2)', lineHeight: 1.7 }}>
                            {renderAnswer(item.a)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}

              <div style={{ marginTop: 24, padding: '16px', background: 'var(--cream)', borderRadius: 10, border: '1px solid var(--border)', textAlign: 'center' }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text1)', marginBottom: 4 }}>Still need help?</div>
                <div style={{ fontSize: 12, color: 'var(--text3)' }}>Use the 💬 Feedback button to send us a question and we'll get back to you.</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
