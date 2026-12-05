# Presentation script: 3 slides, 6 minutes

About 2 minutes per slide, at a relaxed speaking pace (about 130 words a minute).
Each slide has what goes **on the slide** (keep it short) and what to **say**.
Timing cues are in brackets. Numbers come from `docs/anti-spoofing-decisions.docx`.

---

## Slide 1: What the app does (0:00 – 2:00)

**On the slide**

> **Qualcomm Lab Management**
> - Students and teachers: phone app (borrow, return, requests, check in)
> - Lab admin: web dashboard (inventory, returns, approvals, accounts)
> - Lab door: a kiosk tablet for face check-in
> - Borrow and return checked by the camera (QR code + AI item detection)

**Say**

[0:00] Our project manages the Qualcomm lab: its equipment, who may borrow it, and who
came to class. There are three ways in. Students and teachers use a phone app. The lab
admin uses a web dashboard. And a tablet at the lab door works as a check-in kiosk.

[0:25] The core job is borrowing. A student scans the item's QR code, and then the camera
checks the item itself. An AI detection model confirms it really is that item. For a kit,
it counts what is in the box, and the return is compared with that count, so a missing
sensor gets noticed.

[0:50] You can only borrow with a reason. Either you are in a class right now, and the
loan is due when the class ends, or you have an approved request. Requests go to the
right people. A coursework borrow goes to that class's teacher and then the admin. A
personal project needs a YouTube link and a literature review attached.

[1:20] Returning uses the same scan, compared with the scan from checkout. The return only
goes through when the scan passes, so a missing sensor is caught at the door. A photo from
the scan goes to the admin, who checks the item before anyone can borrow it again.

[1:40] Around this are the everyday pieces. A catalog shows what is free, and you can
watch an item to hear when it comes back. Notifications remind you when something is due
soon or overdue, and when class is about to start. The admin can also create accounts
for people who aren't in the school's directory.

---

## Slide 2: Class check-in with a face scan (2:00 – 4:00)

**On the slide**

> **Check-in in two steps**
> 1. **Who:** scan the QR on the kiosk screen with your app (or type your id)
> 2. **Is it really you:** follow the arrows (straight, left, right in a random order);
>    the face is compared with **that one account**
> - The kiosk code changes every 20 s; 3 tries; the admin is alerted about photos

**Say**

[2:00] The second big feature is attendance. Each person registers their face once at the
kiosk, following the same arrows we'll see in a moment. After that, check-in opens ten
minutes before a class and closes twenty minutes after it starts.

[2:15] Step one is saying who you are. The kiosk screen shows a QR code. You scan it with
the app, which is already logged in, so the server now knows who is standing at that
kiosk. If you don't have your phone, you can type your id instead. The code changes every
twenty seconds and as soon as someone scans it, so a photo of it soon stops working.

[2:45] Step two checks that it is really you. The kiosk asks you to look straight, then turn
left and right, in an order the server picks at random. It takes each picture only once
you've held the pose. The server then checks that every picture shows one real face,
pointing the way it asked, and the same person throughout.

[3:15] Finally, it compares your face with the face registered to your account, only that
one, rather than searching everybody. If it matches, your attendance is recorded on the
spot and your phone turns green.

[3:35] If something goes wrong, the kiosk tells you why: too far away, two people in view,
or something that looks like a photo. You get three tries. Every photo attempt, and three
failures in a row, send an alert to the lab admin.

---

## Slide 3: What we found (4:00 – 6:00)

**On the slide**

> **Findings**
> - One photo isn't enough: a picture on a phone passed the first check
> - MiniFASNet: right on straight faces (fake score 0.02–0.36), wrong when the head turns
>   (up to 0.97); photos 0.99–1.00. Glasses are read as fake (0.85–1.0)
> - RetinaFace 3.96 s per frame vs MTCNN 0.31 s, so we use MTCNN
> - Searching every face failed: one face registered under 3 ids → "ambiguous" → 1:1 check

**Say**

[4:00] Some things we found along the way. Our first version took one photo and asked an
anti-spoofing model whether it was real. In testing, a picture shown on a phone passed.
One photo has no depth and no movement, so a flat picture looks just like a face. That is
why real systems use depth cameras, paid video services, or, like banks, random head-turn
prompts. We built the head-turn version.

[4:30] Then we measured. We tested two free models on our own camera. MiniFASNet was
reliable on straight-on faces, but it called turned heads fake, up to 0.97. So it now
judges only the straight picture. The second model missed one photo completely, and image
compression wiped out its signal, so it is only logged. Glasses also look fake to MiniFASNet,
so the kiosk asks people to take them off.

[5:05] Speed mattered too. The more accurate detector, RetinaFace, took about four seconds
per frame on our PC. MTCNN took a third of a second, so a full check takes one to three
seconds.

[5:20] And one design lesson: at first the kiosk searched every registered face. The same
face had been registered under three accounts, so it couldn't tell them apart and refused
everyone. Saying who you are first, then checking one face, fixed that and costs far less.

[5:40] The honest limit: our test set is small, one person and three photo attempts. Stronger
protection needs depth hardware or a model trained on our own camera. Thank you.

---

## Before presenting

- Rehearse once with a timer; if you run long, shorten the [1:40] and [3:35] paragraphs first.
- The numbers are from 16 real-face frames (one person, a phone camera) and 3 photo frames.
  Say "in our tests", not "always".
