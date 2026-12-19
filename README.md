# Quartz Mira

A private paycheck budget that runs on your own server. It's built around getting paid twice a month:

- **Paycheck**: each check gets its own bills, card payments and savings. Check things off as you pay them.
- **Two accounts**: everything planned goes to the bills account (Capital One). What's left goes to the spending account (Chime), and that's your free money. The app tells you how to split the direct deposit.
- **Spending log**: tap *Log spending* every time you buy something. Home shows what's left this check and a safe amount per day until payday.
- **Habits**: needs vs. wants, spending by category, day by day, and your last 8 paychecks side by side.
- **Cards**: balances, APRs, how much of your limits you're using, and a payoff plan (highest APR first or smallest balance first) with a debt-free date and the interest it saves. The plan's minimums and extra payments go straight into each paycheck.
- **Goals**: an amount from every check, progress, and what it takes to reach a target date.

There's no tracking and nothing loads from outside your server. All data is one SQLite file in `./data/mira.db`.

## Install on the NUC (Dockge)

GitHub Actions builds the image `ghcr.io/riseordie-85/quartzmira:latest` on every push, and the stack pulls it.

```bash
sudo mkdir -p /opt/stacks/quartz-mira/data && cd /opt/stacks/quartz-mira
sudo curl -fsSL -o compose.yaml https://raw.githubusercontent.com/riseordie-85/Quartz-Mira/main/compose.yaml
echo "MIRA_PORT=8100" | sudo tee .env
sudo chown 1000:1000 data
sudo docker compose up -d
```

The stack then shows up in Dockge as **quartz-mira**. To update, press **Update** in Dockge after a push and give the build a few minutes to finish on GitHub.

**Optional password:** add `APP_PASSWORD=...` to `.env` and redeploy. If Tailscale is the only way in, you can skip this.

### Phone access (Tailscale + HTTPS)

Other services already use Tailscale HTTPS ports (8443 is Quartz Notes sync), so check `sudo tailscale serve status` first. `tailscale serve` replaces an existing port mapping without warning.

```bash
sudo tailscale serve --bg --https=8444 http://127.0.0.1:8100
```

Open `https://rise-or-die.tail096730.ts.net:8444` in Chrome on the Fold, then choose **Add to Home screen → Install**. Long-press the icon to get a **Log** shortcut.

### Backups

Back up `/opt/stacks/quartz-mira/data` (the database plus `.secret_key`), for example through Syncthing like Nodebook. *Settings → Download backup* also saves everything as one JSON file.

## First-time setup (in the app)

1. **Settings → Paycheck**: take-home amount and your two pay days.
2. **Settings → Bills**: every bill, which check pays it, and its due day. A bill can be paid with a card, which helps build credit.
3. **Cards**: add each card with its balance, APR, minimum, limit, due day and which check pays it. Then choose a strategy and an extra amount per check, and press *Use this plan*.
4. **Goals**: an emergency fund is a good first one.
5. **Settings → Accounts**: press *Use $X* for a fixed bills deposit, then set the same split in your payroll direct deposit.

After that it's simple: log spending as it happens, check off bills on payday, and update card balances when statements come.

## How the numbers work

- **Free money** = the deposit to your spending account − everything you log. Charges you put on a card also count, because that money needs to go to the card.
- **Fixed deposit**: the larger of your two checks' planned totals, plus a buffer, rounded up to $10. The lighter check leaves the extra in the bills account as a cushion.
- **Payoff plan**: a month-by-month simulation. Interest is added, every card gets its minimum, and the extra goes to the first card in strategy order. When a card is paid off, its minimum rolls to the next card. The "minimums only" line keeps minimums flat, so real life takes even longer.

The payoff projections are estimates and aren't financial advice.
