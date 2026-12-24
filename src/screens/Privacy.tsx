import { useState } from 'react';
import { Sheet } from '../ui.tsx';

/** Plain-words privacy note, opened from the login screen and the player's profile. */
export function PrivacyLink() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn ghost small" style={{ width: "auto", alignSelf: "center" }} onClick={() => setOpen(true)}>Privacy</button>
      {open && (
        <Sheet title="Privacy" onClose={() => setOpen(false)}>
          <div className="stack privacy" style={{ gap: 14 }}>
            <p>Port City Padel Club runs this app to book the O2 Padel court at Oxygen Sports Zone, Chattogram. Here is what it keeps about you, and why.</p>
            <h3>What we keep</h3>
            <ul>
              <li>Your email, to send your login code. There is no password.</li>
              <li>Your name, mobile number, level, and a photo if you add one.</li>
              <li>Your bookings, games, tournament results and ranking points.</li>
              <li>Whether you've paid your share of a game. We never see or keep card, bank or bKash details.</li>
              <li>If you turn on notifications, an address your phone gives us to send them.</li>
            </ul>
            <h3>Who sees it</h3>
            <ul>
              <li>Other players see your name, photo, level, the games you're in, tournament entries and rankings.</li>
              <li>Only club staff see your mobile number and email, to call you about a game or help you log in.</li>
            </ul>
            <h3>What we use it for</h3>
            <p>Running bookings, finding players, tournaments and rankings, and sending your codes, reminders, open-spot alerts and bills. Nothing else. We never sell your details or use them for ads.</p>
            <h3>Guests</h3>
            <p>If a host adds your email to invite you, we use it only to send you that game's details and how to get the app.</p>
            <h3>Where it's kept</h3>
            <p>On Cloudflare's servers, which also send our emails. One cookie keeps you logged in. There are no tracking or ad cookies. If the app hits an error, a technical report goes to Sentry so we can fix it. It never includes your name, email or number.</p>
            <h3>Your choices</h3>
            <p>Change your name, number, level or photo any time in Profile. Turn notifications off in your phone's settings. To delete your account and your details, ask the Court Manager at the centre or the Club Admin.</p>
          </div>
        </Sheet>
      )}
    </>
  );
}
