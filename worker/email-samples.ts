// One example of every email the app sends, with pretend names and times, so the Club Admin can check them in a real inbox.
// The wording copies the real messages in index.ts: change both together.

export const EMAIL_SAMPLES: { subject: string; text: string; code?: string }[] = [
  { subject: '482913 is your Port City Padel code', text: 'Your login code is 482913. It works for 10 minutes.', code: '482913' },
  { subject: 'Rafi Ahmed invited you to play padel', text: "Hi Nadia, Rafi Ahmed booked O2 Padel at Oxygen Sports Zone, Chattogram, for Fri 25 Dec at 7:00 PM (1.5h) and added you as a player.\n\nYou don't need the app for this game. Pay at the centre: scan the bKash QR code or pay cash.\n\nTo book and join games yourself, get the Port City Padel app: open the link below on your phone, add it to your home screen, then log in with this email address (nadia@example.com). This game will already be in your account." },
  { subject: 'Rafi Ahmed added you to a padel game', text: 'Rafi Ahmed booked O2 Padel for Fri 25 Dec at 7:00 PM (1.5h) and added you. Everyone pays their share at the centre.' },
  { subject: 'The club booked a game for you', text: "O2 Padel on Fri 25 Dec at 7:00 PM (1.5h) is booked in your name. Can't make it? Cancel it in the app." },
  { subject: 'Padel today at 7:00 PM', text: 'Reminder: O2 Padel, Oxygen Sports Zone, Fri 25 Dec at 7:00 PM (1.5h). Your share of the court: ৳1,125, paid at the centre. Can\'t make it? Tap "Can\'t make it" so others can take your spot.' },
  { subject: 'Spot open: padel Fri 25 Dec at 7:00 PM', text: 'Rafi Ahmed needs one more player (Intermediate or higher) for Fri 25 Dec at 7:00 PM (1.5h) at O2 Padel. Your share is about ৳1,125. Tap Join. First come, first served.' },
  { subject: 'Nadia Karim joined your game on Fri 25 Dec', text: 'Nadia Karim (Intermediate) took the open spot for Fri 25 Dec at 7:00 PM (1.5h).' },
  { subject: 'Nobody took the open spot for 7:00 PM', text: 'Your game at Fri 25 Dec at 7:00 PM (1.5h) has 3 of 4 players. You can play with 3, reschedule it to another time in the app, or cancel.' },
  { subject: 'Nadia Karim dropped out of Fri 25 Dec 7:00 PM', text: "Nadia Karim can't make it to Fri 25 Dec at 7:00 PM (1.5h). The host can open a spot to find someone else, or cancel the booking." },
  { subject: 'Nadia Karim dropped out of Fri 25 Dec 7:00 PM', text: 'Nadia Karim dropped out late (less than 45 minutes before). Their spot is open to everyone at their level right now. Nadia Karim still owes their share unless someone takes the spot. Host: you can wait for a replacement, play with fewer, reschedule once spots close, or cancel.' },
  { subject: 'Your padel game moved to Sat 26 Dec at 8:00 PM', text: 'Rafi Ahmed moved the game from Fri 25 Dec at 7:00 PM (1.5h) to Sat 26 Dec at 8:00 PM. Can\'t make it? Tap "Can\'t make it".' },
  { subject: 'Rafi Ahmed cancelled the game on Fri 25 Dec', text: "Rafi Ahmed cancelled the O2 Padel booking for Fri 25 Dec at 7:00 PM (1.5h). You don't owe anything for it." },
  { subject: 'Your game on Fri 25 Dec is cancelled', text: "The O2 Padel booking for Fri 25 Dec at 7:00 PM (1.5h) is cancelled because the club was told you're not coming, or couldn't confirm it. Nobody owes anything." },
  { subject: 'Your game on Fri 25 Dec is cancelled', text: 'The club needs the court, so the O2 Padel booking for Fri 25 Dec at 7:00 PM (1.5h) is cancelled. Nobody owes anything.' },
  { subject: 'A padel slot opened: Fri 25 Dec at 7:00 PM', text: 'The time you were waiting for (Fri 25 Dec, 7:00 PM, 1.5h) is free now. First to book gets it.' },
  { subject: 'Game finished: your share is ৳1,250', text: 'Bill for Fri 25 Dec at 7:00 PM (1.5h): court 1.5h ৳4,500, Balls ৳500. Your share is ৳1,250. Pay at the centre: scan the bKash QR code or pay cash.' },
  { subject: 'New tournament: Friday Night Cup', text: 'Friday Night Cup (Americano): Fri 1 Jan, 6:00 PM to 10:00 PM, for Beginner to Advanced players, entry ৳500. Tap to sign up.' },
  { subject: 'Friday Night Cup: new times', text: 'Friday Night Cup is now on Sat 2 Jan, 6:00 PM to 10:00 PM.' },
  { subject: 'Friday Night Cup: the draw is ready', text: 'See who you play in Friday Night Cup.' },
  { subject: 'Friday Night Cup: the results are in', text: 'Friday Night Cup is finished. See the final places and your ranking points.' },
  { subject: 'Friday Night Cup is cancelled', text: 'Friday Night Cup on Fri 1 Jan is cancelled. The club will contact you about entry fees.' },
];
