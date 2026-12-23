# Using Rizzy with Siri

Rizzy must be running (`npm run serve`, or the Rizzy app). Siri then talks to it through an Apple Shortcut.

1. Open **Shortcuts** on your Mac and make a new shortcut. Name it **Ask Rizzy**: that name is what you say to Siri.
2. Add the action **Dictate Text** (language: your language).
3. Add **Run Shell Script**. Shell: `/bin/zsh`. Input: **Dictated Text**, passed **as arguments**. Script:
   ```
   /path/to/rizzy/scripts/siri-ask.sh "$1"
   ```
4. Add **Speak Text** with the **Shell Script Result**.
5. Say: "Hey Siri, Ask Rizzy", then your command.

Things that change something (typing, closing an app) ask "Should I go ahead?". Run the shortcut again and say "yes" within 60 seconds.

The script talks to `127.0.0.1` only and sends the private token from `~/.rizzy/token`. Do not share that file.
