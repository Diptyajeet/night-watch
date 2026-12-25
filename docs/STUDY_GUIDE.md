# Study guide

The five hard parts, in plain words, with questions you may be asked.

## 1. False alarms

One failed request means little. Networks hiccup, and servers restart. If each failure sent a message, you would soon ignore them all.

Night Watch asks for more proof before it speaks:

- A failed page is opened again after 20 seconds.
- Three checks in a row must fail before a site is "down". Two in a row must pass before it is "up".
- If **everything** fails at once, the checker blames itself, not twelve sites.

The price is time. A real problem is reported after 10 to 15 minutes, not at once.

**Why are two good checks needed to recover?** A half-broken site answers now and then. With one check, it would open and close incidents all day.

**How do you know the rules hold?** They are pure functions, so a test runs them on thousands of random sequences of good and bad checks. It never sees two open incidents for one site, or a close without an open.

**What can it still get wrong?** All checks come from one place. If the path from that AWS region to one host breaks, the site looks down although visitors can open it.

## 2. Messages that arrive twice

SQS promises to deliver **at least once**. The worker may finish its work and stop before it says "done". The queue then hands the message to another worker.

So handling a message twice must change nothing. This is called being **idempotent**.

Each message has an id. The worker saves that id **in the same transaction** as the counts. On a second delivery the insert fails, because the id is there, and the whole transaction is undone.

**Why the same transaction?** If the id were saved first and the worker stopped, the errors would never be counted. If the counts were saved first, they would be counted twice.

**Why not a FIFO queue?** It removes duplicates only within five minutes, and only between sender and queue. The database write would still need protection.

**How is it tested?** The same message is handled 50 times at once, and counted once.

## 3. Not losing an alert

The checker must do two things: record the incident and send a message. A crash between them loses one.

The answer is the **outbox pattern**. The alert is a row in the database, saved in the same transaction as the incident. Either both exist or neither does. Sending is a separate job, and it can be repeated until it works.

The queue makes sending quick, but it is not trusted. Every checker run also looks for alerts that are still waiting.

To send, a worker **claims** the alert for 45 seconds. If it dies, the claim runs out and another worker takes over.

**Can an alert be sent twice?** Yes, in one narrow case: the worker dies after Telegram accepts the message but before that is saved. No system can fully avoid this unless the receiver removes duplicates, and Telegram does not. You must choose between "maybe twice" and "maybe never". For alarms, choose twice.

**What if Telegram is down?** It waits 30 seconds, then 1 minute, 2, 4, 8, and so on. After three failures it uses Discord, if that is set up.

## 4. Counting correctly

Two workers read "count = 7", both add one, and both write 8. One error is lost.

The fix is to let the database add: `count = count + 5`, on a row that is locked. The second worker waits, then adds to the new number.

**What about a group that does not exist yet?** Two workers may both try to create it. A unique index on site and fingerprint lets only one succeed, and the other uses that row.

**What went wrong while building it?** First, "insert, or ignore if it exists" took a shared lock on the row. Two transactions held it, both wanted to write, and each waited for the other: a **deadlock**. Now the worker looks for the row with a write lock first, and inserts only if it is missing. It also handles groups in a fixed order, so two messages about the same groups cannot block each other. Second, TiDB could briefly not show a row that another transaction had just created. The worker treats that as "try again".

**How is it tested?** 5,000 reports in 1,000 messages, a fifth of them delivered twice, 20 workers at once. The totals must match exactly, on both databases.

## 5. Blocking private addresses

The checker opens any address you type. On a cloud server that is dangerous: `http://169.254.169.254` can hand out cloud passwords. The attack is called **SSRF**, server-side request forgery.

Checking the text of the address is not enough:

- `http://2130706433` is 127.0.0.1 written as one number.
- A normal name can point to 10.0.0.5.
- A public page can redirect to a private one.
- The name can change between your check and your connection. This is **DNS rebinding**.

So Night Watch looks the name up, refuses if any answer is not public, and connects to **that same address**, not to the name. The name is still sent for the certificate and the `Host` header. Every redirect starts again from the first step.

**Why not only allow a list of good sites?** The owner adds sites in the dashboard, so the list is the thing that must be checked. Even with one user, a stolen session should not open the network.

## More questions

**Why MySQL and TiDB?** TiDB has a free hosted plan and speaks MySQL's language. They are not identical: deadlocks look different, new rows appear at different moments, and the planner chooses other indexes. The database tests run on both.

**Why is uptime the same after old checks are deleted?** The daily job counts a whole day into one row before it deletes that day's checks. A test compares uptime before and after.

**What if no check ran?** That time is shown as "no data". Calling it "up" would hide the watcher's own failures.

**Why does the API answer before the error is saved?** The visitor's page should not wait for a database. The queue keeps the message safe until the worker is ready.

**What would you change for a thousand sites?** Check from several places. Start one checker Lambda for each group of sites, instead of one for all. Then store checks in larger time blocks, because the raw rows become the largest cost.
