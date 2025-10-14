import { Card, CardContent } from "@/components/ui/card";
import { Link } from "wouter";

export default function Privacy() {
  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-privacy-title">
        Privacy Policy
      </h1>

      <Card className="mb-6">
        <CardContent className="pt-6 space-y-6 text-sm">
          <section>
            <p className="text-muted-foreground mb-4">
              <strong>Last Updated: October 13, 2025</strong>
            </p>
            <p className="text-muted-foreground">
              PuntersForecast ("we", "our", or "us") is committed to protecting your privacy. This Privacy Policy explains how we collect, use, and safeguard your personal information when you use our sports prediction platform.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">1. Information We Collect</h2>
            <div className="space-y-3 text-muted-foreground">
              <div>
                <h3 className="font-semibold text-foreground mb-2">Account Information</h3>
                <p>When you create an account, we collect:</p>
                <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                  <li>Email address (required for authentication)</li>
                  <li>Name (first and last name)</li>
                  <li>Username (optional)</li>
                  <li>Profile picture URL (optional)</li>
                  <li>Country (optional)</li>
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-foreground mb-2">Activity Data</h3>
                <p>We automatically collect information about your use of the platform:</p>
                <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                  <li>Match predictions and picks</li>
                  <li>Chat messages and match discussions</li>
                  <li>Direct messages with other users</li>
                  <li>Achievement progress and unlocks</li>
                  <li>Stars earned, streaks, and rank progression</li>
                  <li>Follows and social interactions</li>
                  <li>Notification preferences</li>
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-foreground mb-2">Technical Data</h3>
                <p>We collect technical information for service operation:</p>
                <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                  <li>Session data and cookies</li>
                  <li>IP address and browser information</li>
                  <li>Device type and operating system</li>
                  <li>Access times and page visits</li>
                </ul>
              </div>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">2. How We Use Your Information</h2>
            <div className="text-muted-foreground space-y-2">
              <p>We use your personal information to:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Provide and maintain the PuntersForecast service</li>
                <li>Authenticate your account and manage your session</li>
                <li>Enable social features (chat, following, leaderboards)</li>
                <li>Track your predictions, achievements, and rank progression</li>
                <li>Send notifications based on your preferences</li>
                <li>Improve our AI prediction system ("The Machine")</li>
                <li>Prevent fraud and ensure platform security</li>
                <li>Comply with legal obligations</li>
              </ul>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">3. Legal Basis for Processing (GDPR)</h2>
            <div className="text-muted-foreground space-y-2">
              <p>Under GDPR, we process your data based on:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li><strong>Consent:</strong> You have given clear consent for us to process your personal data for specific purposes (accepting this policy)</li>
                <li><strong>Contract:</strong> Processing is necessary to fulfill our service agreement with you</li>
                <li><strong>Legitimate Interests:</strong> Processing is necessary for our legitimate interests (improving service, preventing fraud)</li>
              </ul>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">4. Data Sharing and Disclosure</h2>
            <div className="text-muted-foreground space-y-2">
              <p><strong>We do not sell your personal data to third parties.</strong></p>
              <p className="mt-2">We may share your information with:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li><strong>Service Providers:</strong> Replit (hosting), Neon (database), Groq (AI predictions)</li>
                <li><strong>Public Data:</strong> Your username, predictions, rank, and public profile information are visible to other users</li>
                <li><strong>Legal Requirements:</strong> When required by law or to protect our legal rights</li>
              </ul>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">5. Data Retention</h2>
            <div className="text-muted-foreground space-y-2">
              <p>We retain your personal information for as long as:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Your account is active</li>
                <li>Needed to provide our services</li>
                <li>Required to comply with legal obligations</li>
                <li>Necessary to resolve disputes or enforce agreements</li>
              </ul>
              <p className="mt-2">
                When you delete your account, we permanently remove all your personal data within 30 days, except where we must retain it for legal compliance.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">6. Your Rights (GDPR)</h2>
            <div className="text-muted-foreground space-y-2">
              <p>Under GDPR, you have the right to:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li><strong>Access:</strong> Request a copy of your personal data (<Link href="/settings/privacy" className="text-primary underline">Download My Data</Link>)</li>
                <li><strong>Rectification:</strong> Correct inaccurate or incomplete data (via Settings)</li>
                <li><strong>Erasure:</strong> Request deletion of your data (<Link href="/settings/privacy" className="text-primary underline">Delete My Account</Link>)</li>
                <li><strong>Restriction:</strong> Request we limit processing of your data</li>
                <li><strong>Portability:</strong> Receive your data in a structured, machine-readable format</li>
                <li><strong>Objection:</strong> Object to processing based on legitimate interests</li>
                <li><strong>Withdraw Consent:</strong> Withdraw consent at any time (doesn't affect prior processing)</li>
              </ul>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">7. Data Security</h2>
            <div className="text-muted-foreground space-y-2">
              <p>We implement security measures to protect your data:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Encrypted connections (HTTPS/TLS)</li>
                <li>Secure authentication via Replit Auth (OIDC)</li>
                <li>Password hashing using bcrypt</li>
                <li>Protected database access with role-based permissions</li>
                <li>Regular security updates and monitoring</li>
              </ul>
              <p className="mt-2">
                However, no method of transmission over the internet is 100% secure. We cannot guarantee absolute security.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">8. Cookies and Tracking</h2>
            <div className="text-muted-foreground space-y-2">
              <p>We use cookies and similar technologies for:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Authentication and session management</li>
                <li>Remembering your preferences</li>
                <li>Analyzing usage patterns to improve our service</li>
              </ul>
              <p className="mt-2">
                You can control cookies through your browser settings, but some features may not work properly if you disable them.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">9. International Data Transfers</h2>
            <div className="text-muted-foreground">
              <p>
                Your data may be transferred to and processed in countries outside the European Economic Area (EEA). We ensure appropriate safeguards are in place to protect your data in accordance with GDPR requirements.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">10. Children's Privacy</h2>
            <div className="text-muted-foreground">
              <p>
                PuntersForecast is not intended for users under 16 years of age. We do not knowingly collect personal information from children. If you believe we have collected information from a child, please contact us immediately.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">11. Changes to This Policy</h2>
            <div className="text-muted-foreground">
              <p>
                We may update this Privacy Policy from time to time. We will notify you of significant changes by email or prominent notice on our platform. Continued use after changes constitutes acceptance of the updated policy.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">12. Contact Us</h2>
            <div className="text-muted-foreground">
              <p>
                If you have questions about this Privacy Policy or want to exercise your rights, contact us at:
              </p>
              <p className="mt-2 font-mono">
                Email: privacy@puntersforecast.com
              </p>
              <p className="mt-4">
                <strong>Data Protection Officer:</strong> For GDPR-related inquiries, you may also contact our DPO at dpo@puntersforecast.com
              </p>
              <p className="mt-4">
                <strong>Supervisory Authority:</strong> You have the right to lodge a complaint with your local data protection authority if you believe we have violated your privacy rights.
              </p>
            </div>
          </section>

          <section className="pt-4 border-t">
            <p className="text-xs text-muted-foreground">
              This policy complies with the EU General Data Protection Regulation (GDPR) and applies to all users worldwide.
            </p>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
