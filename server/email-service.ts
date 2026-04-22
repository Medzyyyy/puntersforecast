import nodemailer from 'nodemailer';

function createTransport() {
  // Google displays App Passwords with spaces (e.g. "fbbz rbdt jgej bcgg")
  // but SMTP authentication requires them without spaces.
  const pass = (process.env.GMAIL_APP_PASSWORD ?? '').replace(/\s+/g, '');
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: process.env.GMAIL_USER,
      pass,
    },
  });
}

const FROM = `PuntersForecast <${process.env.GMAIL_USER ?? 'admin@puntersforecast.com'}>`;

/**
 * Gate cron-triggered notification emails (signal-live, lineup-change, etc.)
 * so they only fire from the deployed production app.
 *
 * Why: dev/preview environments sync the same fixtures from external feeds
 * but generate their own internal match UUIDs. When a dev cron sent a
 * "Signal Live" email, the link would 404 on production because that UUID
 * only exists in the dev DB. Suppressing notification emails in dev fixes
 * that at the source — and prevents spamming real users from preview runs.
 *
 * Transactional emails (verification, password reset, OTP, welcome, API
 * trial) are intentionally NOT gated — those need to work in dev for
 * developer testing.
 *
 * Override with NOTIFICATION_EMAILS_ENABLED=1 if you ever need to test the
 * full flow from a non-production environment.
 */
function notificationEmailsEnabled(): boolean {
  if (process.env.NOTIFICATION_EMAILS_ENABLED === '1') return true;
  return (
    process.env.REPLIT_DEPLOYMENT === '1' ||
    process.env.NODE_ENV === 'production'
  );
}

/**
 * Public-facing base URL used in every email link. Resolution order:
 *   1. PUBLIC_APP_URL env var (lets ops override without code changes)
 *   2. Custom production domain when running in production
 *   3. The Replit dev domain (REPLIT_DOMAINS) — only used in dev/preview
 *   4. http://localhost:5000 as a final fallback
 *
 * Without this, emails sent from production were linking to the internal
 * janeway.replit.dev preview URL instead of www.puntersforecast.com.
 */
function getAppBaseUrl(): string {
  const PROD_URL = 'https://www.puntersforecast.com';

  const override = process.env.PUBLIC_APP_URL?.trim();
  if (override) {
    return override.replace(/\/$/, '');
  }

  // Treat any of these as "running in the deployed environment"
  const isDeployed =
    process.env.REPLIT_DEPLOYMENT === '1' ||
    process.env.NODE_ENV === 'production';
  if (isDeployed) {
    return PROD_URL;
  }

  // Otherwise pick the first non-dev-preview Replit domain we find. We
  // never want emails (which are sent to real users) to link to a
  // .replit.dev / .janeway.replit.dev preview URL.
  const replitDomains = (process.env.REPLIT_DOMAINS ?? '')
    .split(',')
    .map(d => d.trim())
    .filter(Boolean);
  const realDomain = replitDomains.find(
    d => !/\.replit\.dev$/i.test(d) && !/\.janeway\.replit\.dev$/i.test(d),
  );
  if (realDomain) {
    return `https://${realDomain}`;
  }

  // If the only domain available is a dev preview, prefer the prod URL
  // over leaking the preview link into an email.
  if (replitDomains.length > 0) {
    return PROD_URL;
  }

  return 'http://localhost:5000';
}

export async function sendVerificationEmail(
  to: string,
  code: string,
  username: string
) {
  const transporter = createTransport();
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject: '[PuntersForecast] Your verification code',
      html: `
        <!DOCTYPE html>
        <html>
          <head>
            <style>
              body { font-family: 'Courier New', Courier, monospace; background-color: #000000; color: #ffffff; padding: 20px; line-height: 1.6; }
              p { color: #ffffff !important; }
              .container { max-width: 600px; margin: 0 auto; background-color: #0a0a0a; border: 2px solid #ffffff; padding: 30px; }
              .header { border-bottom: 2px solid #ffffff; padding-bottom: 20px; margin-bottom: 20px; }
              .header h1 { font-size: 18px; margin: 0; color: #ffffff !important; }
              .code-box { background-color: #ffffff; color: #000000; font-size: 36px; font-weight: bold; letter-spacing: 12px; text-align: center; padding: 20px; margin: 24px 0; }
              .footer { border-top: 2px solid #ffffff; margin-top: 30px; padding-top: 20px; font-size: 12px; color: #cccccc; }
              a { color: #ffffff !important; }
              strong { color: #ffffff !important; }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>Email Verification</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              <p>Enter the code below to verify your email address and access your account:</p>
              <div class="code-box">${code}</div>
              <p>This code expires in <strong>15 minutes</strong>.</p>
              <p>If you didn't create an account, you can safely ignore this email.</p>
              <div class="footer">
                <p>&#9658; PuntersForecast - The Machine's predictions never sleep</p>
                <p>This is an automated message. Please do not reply to this email.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log('[EMAIL] Verification email sent to:', to);
  } catch (error) {
    console.error('[EMAIL] Error sending verification email:', error);
    throw new Error('Failed to send verification email');
  }
}

export async function sendPasswordResetEmail(
  to: string,
  resetToken: string,
  username: string
) {
  const resetUrl = `${getAppBaseUrl()}/reset-password/${resetToken}`;
  const transporter = createTransport();
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject: '[PuntersForecast] Password Reset Request',
      html: `
        <!DOCTYPE html>
        <html>
          <head>
            <style>
              body { font-family: 'Courier New', Courier, monospace; background-color: #000000; color: #ffffff; padding: 20px; line-height: 1.6; }
              p { color: #ffffff !important; }
              .container { max-width: 600px; margin: 0 auto; background-color: #0a0a0a; border: 2px solid #ffffff; padding: 30px; }
              .header { border-bottom: 2px solid #ffffff; padding-bottom: 20px; margin-bottom: 20px; }
              .header h1 { font-size: 18px; margin: 0; color: #ffffff !important; }
              .button { display: inline-block; background-color: #ffffff; color: #000000 !important; padding: 12px 24px; text-decoration: none; font-weight: bold; margin: 20px 0; }
              .footer { border-top: 2px solid #ffffff; margin-top: 30px; padding-top: 20px; font-size: 12px; color: #cccccc; }
              a { color: #ffffff !important; }
              strong { color: #ffffff !important; }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>Password Reset Request</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              <p>You requested to reset your password. Click the button below to create a new password:</p>
              <a href="${resetUrl}" class="button">RESET PASSWORD</a>
              <p>Or copy and paste this link into your browser:</p>
              <p style="word-break: break-all; color: #ffffff !important;">${resetUrl}</p>
              <p>This link will expire in <strong>1 hour</strong>.</p>
              <p>If you didn't request this password reset, you can safely ignore this email.</p>
              <div class="footer">
                <p>&#9658; PuntersForecast - The Machine's predictions never sleep</p>
                <p>This is an automated message. Please do not reply to this email.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log('[EMAIL] Password reset email sent to:', to);
  } catch (error) {
    console.error('[EMAIL] Error sending password reset email:', error);
    throw new Error('Failed to send password reset email');
  }
}

const SHARED_STYLES = `
  body { font-family: 'Courier New', Courier, monospace; background-color: #000000; color: #ffffff; padding: 20px; line-height: 1.6; }
  p { color: #ffffff !important; }
  .container { max-width: 600px; margin: 0 auto; background-color: #0a0a0a; border: 2px solid #ffffff; padding: 30px; }
  .header { border-bottom: 2px solid #ffffff; padding-bottom: 20px; margin-bottom: 20px; }
  .header h1 { font-size: 18px; margin: 0; color: #ffffff !important; }
  .code-box { background-color: #ffffff; color: #000000; font-size: 36px; font-weight: bold; letter-spacing: 12px; text-align: center; padding: 20px; margin: 24px 0; }
  .button { display: inline-block; background-color: #ffffff; color: #000000 !important; padding: 12px 24px; text-decoration: none; font-weight: bold; margin: 20px 0; }
  .footer { border-top: 2px solid #ffffff; margin-top: 30px; padding-top: 20px; font-size: 12px; color: #cccccc; }
  a { color: #ffffff !important; }
  strong { color: #ffffff !important; }
`;

export async function sendPasswordChangedEmail(to: string, username: string) {
  const transporter = createTransport();
  const changedAt = new Date().toUTCString();
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject: '[PuntersForecast] Your password was changed',
      html: `
        <!DOCTYPE html>
        <html>
          <head><style>${SHARED_STYLES}</style></head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>Security Alert</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              <p>Your PuntersForecast password was successfully changed on <strong>${changedAt}</strong>.</p>
              <p>If you made this change, no further action is needed.</p>
              <p>If you did <strong>not</strong> make this change, please reset your password immediately using the link below or contact our support team.</p>
              <a href="${getAppBaseUrl()}/forgot-password" class="button">RESET PASSWORD</a>
              <div class="footer">
                <p>&#9658; PuntersForecast - The Machine's predictions never sleep</p>
                <p>This is an automated security notification. Please do not reply to this email.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log('[EMAIL] Password changed notification sent to:', to);
  } catch (error) {
    console.error('[EMAIL] Error sending password changed email:', error);
    // Non-fatal — do not re-throw
  }
}

export async function sendWelcomeEmail(to: string, username: string) {
  const transporter = createTransport();
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject: '[PuntersForecast] Welcome — The Machine is ready',
      html: `
        <!DOCTYPE html>
        <html>
          <head><style>${SHARED_STYLES}</style></head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>Welcome</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              <p>Your account is verified and ready. Welcome to PuntersForecast — where AI-powered sports predictions meet the community.</p>
              <p>Here's what you can do right away:</p>
              <p><strong>&#9658; Make picks</strong> — agree or disagree with The Machine's predictions for today's matches.</p>
              <p><strong>&#9658; Earn stars</strong> — correct picks earn you stars and move you up the leaderboard.</p>
              <p><strong>&#9658; Track your streak</strong> — build a winning streak to unlock higher ranks.</p>
              <p><strong>&#9658; Developer API</strong> — access our prediction data programmatically from My API.</p>
              <a href="${getAppBaseUrl()}" class="button">START PICKING</a>
              <div class="footer">
                <p>&#9658; PuntersForecast - The Machine's predictions never sleep</p>
                <p>You're receiving this because you created a PuntersForecast account. Do not reply to this email.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log('[EMAIL] Welcome email sent to:', to);
  } catch (error) {
    console.error('[EMAIL] Error sending welcome email:', error);
    // Non-fatal — do not re-throw
  }
}

export async function sendLineupChangeEmail(
  to: string,
  username: string,
  homeTeam: string,
  awayTeam: string,
  matchId: string,
  changedPlayers: { name: string; team: string; newStatus: string }[],
  revoteUntil: Date
) {
  if (!notificationEmailsEnabled()) {
    console.log(`[EMAIL] (dev) suppressed lineup-change email for ${homeTeam} vs ${awayTeam} → ${to}`);
    return;
  }
  const appUrl = getAppBaseUrl();
  const matchUrl = `${appUrl}/match/${matchId}`;
  const deadline = revoteUntil.toUTCString();

  const playerRows = changedPlayers
    .map(p => `<tr><td style="padding:6px 12px;border-bottom:1px solid #333;color:#ffffff;">${p.name}</td><td style="padding:6px 12px;border-bottom:1px solid #333;color:#ffffff;">${p.team}</td><td style="padding:6px 12px;border-bottom:1px solid #333;color:#ff4444;font-weight:bold;">${p.newStatus}</td></tr>`)
    .join('');

  const transporter = createTransport();
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject: `[PuntersForecast] Prediction Changed: ${homeTeam} vs ${awayTeam}`,
      html: `
        <!DOCTYPE html>
        <html>
          <head><style>${SHARED_STYLES}</style></head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>Prediction Updated — Lineup Change</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              <p>A significant lineup change has been detected for a match you picked on. The machine prediction has been refreshed.</p>
              <p style="font-size:18px;font-weight:bold;color:#ffffff;">${homeTeam} vs ${awayTeam}</p>
              <table style="width:100%;border-collapse:collapse;margin:16px 0;">
                <thead>
                  <tr>
                    <th style="padding:6px 12px;border-bottom:2px solid #ffffff;text-align:left;color:#ffffff;">Player</th>
                    <th style="padding:6px 12px;border-bottom:2px solid #ffffff;text-align:left;color:#ffffff;">Team</th>
                    <th style="padding:6px 12px;border-bottom:2px solid #ffffff;text-align:left;color:#ffffff;">Status</th>
                  </tr>
                </thead>
                <tbody>${playerRows}</tbody>
              </table>
              <p>Your current pick <strong>still stands</strong> — you don't need to do anything if you're happy with it.</p>
              <p>If you'd like to change your pick, you have until: <strong>${deadline}</strong></p>
              <a href="${matchUrl}" class="button">REVIEW &amp; UPDATE PICK</a>
              <div class="footer">
                <p>&#9658; PuntersForecast - The Machine's predictions never sleep</p>
                <p>This is an automated message. Please do not reply to this email.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log(`[EMAIL] Lineup change email sent to: ${to}`);
  } catch (error) {
    console.error('[EMAIL] Error sending lineup change email:', error);
  }
}

export async function sendOddsReadyEmail(
  to: string,
  username: string,
  homeTeam: string,
  awayTeam: string,
  matchId: string
) {
  if (!notificationEmailsEnabled()) {
    console.log(`[EMAIL] (dev) suppressed odds-ready email for ${homeTeam} vs ${awayTeam} → ${to}`);
    return;
  }
  const appUrl = getAppBaseUrl();
  const matchUrl = `${appUrl}/match/${matchId}`;

  const transporter = createTransport();
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject: `[PuntersForecast] Signal Live: ${homeTeam} vs ${awayTeam}`,
      html: `
        <!DOCTYPE html>
        <html>
          <head><style>${SHARED_STYLES}</style></head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>Signal Live</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              <p>Market odds are now available for your upcoming match. The machine's betting signal is ready.</p>
              <p style="font-size:18px;font-weight:bold;color:#ffffff;">${homeTeam} vs ${awayTeam}</p>
              <p>Check the full prediction breakdown, probability analysis, and recommended bet now — before lines move.</p>
              <a href="${matchUrl}" class="button">VIEW BETTING SIGNAL</a>
              <div class="footer">
                <p>&#9658; PuntersForecast - The Machine's predictions never sleep</p>
                <p>This is an automated message. Please do not reply to this email.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log(`[EMAIL] Odds-ready email sent to: ${to}`);
  } catch (error) {
    console.error('[EMAIL] Error sending odds-ready email:', error);
  }
}

export async function sendOddsReadySportDigestEmail(
  to: string,
  username: string,
  sport: string,
  matches: { homeTeam: string; awayTeam: string; matchId: string }[]
) {
  if (matches.length === 0) return;
  if (!notificationEmailsEnabled()) {
    console.log(`[EMAIL] (dev) suppressed ${sport} signal digest (${matches.length} match) → ${to}`);
    return;
  }

  const appUrl = getAppBaseUrl();

  const matchRows = matches.map(m => `
    <tr>
      <td style="padding:8px 0;border-bottom:1px solid #2a2a2a;">
        <a href="${appUrl}/match/${m.matchId}" style="color:#ffffff;text-decoration:none;font-weight:bold;">
          ${m.homeTeam} vs ${m.awayTeam}
        </a>
      </td>
      <td style="padding:8px 0;border-bottom:1px solid #2a2a2a;text-align:right;">
        <a href="${appUrl}/match/${m.matchId}" style="color:#9ca3af;text-decoration:none;font-size:12px;">View signal &rarr;</a>
      </td>
    </tr>
  `).join('');

  const matchCount = matches.length;
  const subject = matchCount === 1
    ? `[PuntersForecast] ${sport} Signal Live: ${matches[0].homeTeam} vs ${matches[0].awayTeam}`
    : `[PuntersForecast] ${matchCount} ${sport} signals live`;

  const transporter = createTransport();
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject,
      html: `
        <!DOCTYPE html>
        <html>
          <head><style>${SHARED_STYLES}</style></head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>${sport} &mdash; ${matchCount} signal${matchCount > 1 ? 's' : ''} live</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              <p>Market odds are now available for the following ${sport} match${matchCount > 1 ? 'es' : ''}. The machine's betting signal${matchCount > 1 ? 's are' : ' is'} ready.</p>
              <table style="width:100%;border-collapse:collapse;margin:16px 0;">
                ${matchRows}
              </table>
              <p style="font-size:12px;color:#9ca3af;">Tap any match above to see the full prediction breakdown, probability analysis, and recommended bet &mdash; before lines move.</p>
              <div class="footer">
                <p>&#9658; PuntersForecast - The Machine's predictions never sleep</p>
                <p>This is an automated message. Please do not reply to this email.</p>
                <p style="font-size:10px;color:#6b7280;">You're receiving one email per sport per cycle. Manage email preferences in your account settings.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log(`[EMAIL] ${sport} signal digest (${matchCount} match${matchCount > 1 ? 'es' : ''}) sent to: ${to}`);
  } catch (error) {
    console.error('[EMAIL] Error sending odds-ready digest email:', error);
  }
}

export async function sendLoginOtpEmail(to: string, code: string, username: string) {
  const transporter = createTransport();
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject: '[PuntersForecast] Your login verification code',
      html: `
        <!DOCTYPE html>
        <html>
          <head><style>${SHARED_STYLES}</style></head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>Login Verification</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              <p>Someone (hopefully you) is logging in to your PuntersForecast account. Enter the code below to complete sign-in:</p>
              <div class="code-box">${code}</div>
              <p>This code expires in <strong>10 minutes</strong>.</p>
              <p>If you did not attempt to log in, your password may be compromised. Reset it immediately.</p>
              <div class="footer">
                <p>&#9658; PuntersForecast - The Machine's predictions never sleep</p>
                <p>This is an automated message. Please do not reply to this email.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log('[EMAIL] Login OTP sent to:', to);
  } catch (error) {
    console.error('[EMAIL] Error sending login OTP email:', error);
    throw new Error('Failed to send login verification code');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// API trial lifecycle e-mails
// ─────────────────────────────────────────────────────────────────────────────

export async function sendApiTrialStartedEmail(
  to: string,
  username: string,
  opts: { tier: 'data' | 'pro'; planLabel: string; priceLabel: string; trialEndsAt: Date }
) {
  const transporter = createTransport();
  const dateStr = opts.trialEndsAt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const baseUrl = getAppBaseUrl();
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject: `[PuntersForecast API] Your 14-day free trial has started`,
      html: `
        <!DOCTYPE html>
        <html>
          <head><style>${SHARED_STYLES}</style></head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>API Trial Started</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              <p>Your <strong>14-day free trial</strong> of the PuntersForecast <strong>${opts.planLabel}</strong> plan is now active. You will not be charged until <strong>${dateStr}</strong>.</p>
              <p><strong>What you can do during the trial:</strong></p>
              <p>&#9658; Hit every endpoint your tier unlocks — no rate-limit penalty.</p>
              <p>&#9658; Wire the API into your app, dashboard, or Discord bot.</p>
              <p>&#9658; Verify our predictions match what you see at <a href="${baseUrl}/track-record">/track-record</a>.</p>
              <p><strong>What happens on day 14:</strong></p>
              <p>Your card will be automatically charged <strong>${opts.priceLabel}</strong> and your service continues uninterrupted. Cancel anytime before then from <a href="${baseUrl}/my-api">My API</a> with one click — no questions asked, no charge.</p>
              <a href="${baseUrl}/my-api" class="button">VIEW MY API KEY</a>
              <div class="footer">
                <p>&#9658; You're receiving this because you started a 14-day free trial. Manage your subscription at any time from My API. Do not reply to this email.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log('[EMAIL] API trial started email sent to:', to);
  } catch (error) {
    console.error('[EMAIL] Error sending trial started email:', error);
  }
}

export async function sendApiTrialEndingEmail(
  to: string,
  username: string,
  opts: { daysRemaining: 3 | 1; planLabel: string; priceLabel: string; trialEndsAt: Date }
) {
  const transporter = createTransport();
  const dateStr = opts.trialEndsAt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const baseUrl = getAppBaseUrl();
  const headline = opts.daysRemaining === 3
    ? 'Your free trial ends in 3 days'
    : 'Your free trial ends tomorrow';
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject: `[PuntersForecast API] ${headline} — first charge ${opts.priceLabel}`,
      html: `
        <!DOCTYPE html>
        <html>
          <head><style>${SHARED_STYLES}</style></head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>${headline}</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              <p>Heads-up — your 14-day free trial of the <strong>${opts.planLabel}</strong> plan ends on <strong>${dateStr}</strong>.</p>
              <p>If you do nothing, your card will be charged <strong>${opts.priceLabel}</strong> on that date and your API access will continue without interruption.</p>
              <p><strong>If the API isn't a fit:</strong> cancel in one click from <a href="${baseUrl}/my-api">My API</a> before the trial ends and you will <strong>not be charged</strong>.</p>
              <p><strong>Loving it so far?</strong> No action needed — sit back and let it auto-renew.</p>
              <a href="${baseUrl}/my-api" class="button">MANAGE SUBSCRIPTION</a>
              <div class="footer">
                <p>&#9658; You can cancel anytime, no questions asked. Do not reply to this email.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log(`[EMAIL] API trial ${opts.daysRemaining}-day reminder sent to:`, to);
  } catch (error) {
    console.error('[EMAIL] Error sending trial ending email:', error);
  }
}

export async function sendApiTrialEndedEmail(
  to: string,
  username: string,
  opts: { converted: boolean; planLabel: string; priceLabel: string }
) {
  const transporter = createTransport();
  const baseUrl = getAppBaseUrl();
  const subject = opts.converted
    ? `[PuntersForecast API] You're now on the ${opts.planLabel} plan`
    : `[PuntersForecast API] Your trial has ended`;
  try {
    await transporter.sendMail({
      from: FROM,
      to,
      subject,
      html: `
        <!DOCTYPE html>
        <html>
          <head><style>${SHARED_STYLES}</style></head>
          <body>
            <div class="container">
              <div class="header">
                <h1>&#9658; PUNTERS FORECAST</h1>
                <p>${opts.converted ? 'Welcome to ' + opts.planLabel : 'Trial Ended'}</p>
              </div>
              <p>Hello <strong>${username}</strong>,</p>
              ${opts.converted
                ? `<p>Your 14-day free trial has ended and your <strong>${opts.planLabel}</strong> subscription (${opts.priceLabel}) is now active. Thanks for trusting PuntersForecast — keep building.</p>
                   <p>You can manage your subscription, change plans, or cancel anytime from <a href="${baseUrl}/my-api">My API</a>.</p>`
                : `<p>Your free trial has ended and your card was not charged. Your API key has been moved back to the <strong>Free</strong> tier (100 req/hour, single-sport access).</p>
                   <p>If you'd like to come back, you can re-subscribe anytime — no second trial, but no commitment either.</p>`
              }
              <a href="${baseUrl}/my-api" class="button">OPEN MY API</a>
              <div class="footer">
                <p>&#9658; Do not reply to this email.</p>
              </div>
            </div>
          </body>
        </html>
      `,
    });
    console.log('[EMAIL] API trial ended email sent to:', to);
  } catch (error) {
    console.error('[EMAIL] Error sending trial ended email:', error);
  }
}
