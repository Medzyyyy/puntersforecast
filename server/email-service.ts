import nodemailer from 'nodemailer';

function createTransport() {
  // Google displays App Passwords with spaces (e.g. "fbbz rbdt jgej bcgg")
  // but SMTP authentication requires them without spaces.
  const pass = (process.env.GMAIL_APP_PASSWORD ?? '').replace(/\s+/g, '');
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    auth: {
      user: process.env.GMAIL_USER,
      pass,
    },
  });
}

const FROM = `PuntersForecast <${process.env.GMAIL_USER ?? 'admin@puntersforecast.com'}>`;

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
  const resetUrl = `${process.env.REPLIT_DOMAINS?.split(',')[0] || 'http://localhost:5000'}/reset-password/${resetToken}`;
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
