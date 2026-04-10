import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { usePageMeta } from "@/hooks/usePageMeta";

export default function Privacy() {
  usePageMeta(
    "Privacy Policy",
    "PuntersForecast privacy policy. How we collect, store, and use your data.",
    "/privacy"
  );
  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-page-title">
        Privacy Policy
      </h1>
      
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="font-mono">Last Updated: March 23, 2026</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6 text-sm">
            <section>
              <h2 className="text-xl font-mono font-bold mb-3">1. Introduction</h2>
              <p className="text-muted-foreground leading-relaxed">
                Welcome to PuntersForecast ("we," "our," or "us"). We are committed to protecting your personal data and your right to privacy. This Privacy Policy explains what information we collect, how we use it, and your rights under the General Data Protection Regulation (GDPR).
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">2. Data Controller</h2>
              <p className="text-muted-foreground leading-relaxed">
                PuntersForecast is the data controller responsible for your personal data. For any privacy-related questions or requests, please contact us at:
              </p>
              <p className="font-mono mt-2">
                Email: admin@puntersforecast.com
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">3. Information We Collect</h2>
              <div className="space-y-3">
                <div>
                  <h3 className="font-mono font-semibold mb-2">3.1 Account Information</h3>
                  <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                    <li>Email address (required for authentication)</li>
                    <li>First name and last name</li>
                    <li>Username (auto-generated if not provided)</li>
                    <li>Password (encrypted and securely stored)</li>
                    <li>Country (optional)</li>
                  </ul>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">3.2 Activity Data</h3>
                  <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                    <li>Match predictions and picks</li>
                    <li>Chat messages in match rooms</li>
                    <li>Direct messages with other users</li>
                    <li>Achievement progress and unlocks</li>
                    <li>Stars earned, streaks, and rank progression</li>
                    <li>User follows and social interactions</li>
                  </ul>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">3.3 Technical Data</h3>
                  <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                    <li>Session cookies (essential for login functionality)</li>
                    <li>Browser type and version</li>
                    <li>Device information and operating system</li>
                    <li>IP address and general location</li>
                    <li>Access times and usage patterns</li>
                  </ul>
                </div>
              </div>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">4. How We Use Your Information</h2>
              <p className="text-muted-foreground leading-relaxed mb-3">
                We use your personal data for the following purposes:
              </p>
              <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                <li>To provide and maintain the PuntersForecast service</li>
                <li>To authenticate your account and manage your sessions</li>
                <li>To track your predictions, achievements, and rank progression</li>
                <li>To enable social features (chat, follows, leaderboards)</li>
                <li>To send you notifications about match starts, achievements, and rank ups (if enabled)</li>
                <li>To improve our service and user experience</li>
                <li>To prevent fraud and ensure platform security</li>
                <li>To comply with legal obligations</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">5. Legal Basis for Processing</h2>
              <p className="text-muted-foreground leading-relaxed mb-3">
                Under GDPR, we process your personal data based on:
              </p>
              <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                <li><strong>Contract Performance:</strong> To provide the services you signed up for</li>
                <li><strong>Legitimate Interests:</strong> To improve our service, prevent fraud, and ensure security</li>
                <li><strong>Consent:</strong> For optional features like email notifications (which you can withdraw at any time)</li>
                <li><strong>Legal Obligation:</strong> To comply with applicable laws and regulations</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">6. Data Sharing and Third Parties</h2>
              <p className="text-muted-foreground leading-relaxed">
                We do not sell your personal data. We may share your information only in the following circumstances:
              </p>
              <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4 mt-3">
                <li><strong>Service Providers:</strong> Database hosting (Neon/PostgreSQL), authentication services, and AI prediction services</li>
                <li><strong>Legal Requirements:</strong> When required by law or to protect our rights</li>
                <li><strong>Public Information:</strong> Your username, predictions, and public messages are visible to other users as part of the platform's social features</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">7. Data Retention</h2>
              <p className="text-muted-foreground leading-relaxed">
                We retain your personal data for as long as your account is active or as needed to provide you services. When you delete your account, we will permanently delete your personal data within 30 days, except where we are required to retain it for legal or regulatory purposes.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">8. Cookies and Tracking</h2>
              <p className="text-muted-foreground leading-relaxed">
                We use two categories of first-party cookies. <strong>Essential session cookies</strong> are required for login and core platform functionality. <strong>Analytics cookies</strong> (<code>_vid</code>) assign an anonymous random identifier to each browser so we can count unique visitors and detect your approximate country for our internal audience statistics — no personally identifiable information is stored. We do not use third-party tracking cookies or advertising cookies.
              </p>
              <p className="text-muted-foreground leading-relaxed mt-3">
                You can manage cookies through your browser settings, but disabling essential cookies may prevent you from using certain features of the platform.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">9. Your GDPR Rights</h2>
              <p className="text-muted-foreground leading-relaxed mb-3">
                Under GDPR, you have the following rights:
              </p>
              <ul className="list-disc list-inside text-muted-foreground space-y-2 ml-4">
                <li><strong>Right to Access:</strong> Request a copy of your personal data</li>
                <li><strong>Right to Rectification:</strong> Correct inaccurate or incomplete data</li>
                <li><strong>Right to Erasure:</strong> Request deletion of your personal data ("right to be forgotten")</li>
                <li><strong>Right to Data Portability:</strong> Receive your data in a structured, machine-readable format</li>
                <li><strong>Right to Restrict Processing:</strong> Request limitation on how we use your data</li>
                <li><strong>Right to Object:</strong> Object to processing based on legitimate interests</li>
                <li><strong>Right to Withdraw Consent:</strong> Withdraw consent for optional features at any time</li>
              </ul>
              <p className="text-muted-foreground leading-relaxed mt-3">
                To exercise these rights, please contact us at admin@puntersforecast.com or use the account settings page.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">10. Data Security</h2>
              <p className="text-muted-foreground leading-relaxed">
                We implement appropriate technical and organizational measures to protect your personal data against unauthorized access, alteration, disclosure, or destruction. These include encryption, secure session management, password hashing, and regular security assessments.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">11. International Data Transfers</h2>
              <p className="text-muted-foreground leading-relaxed">
                Your data may be processed and stored in countries outside your country of residence. When we transfer data internationally, we ensure appropriate safeguards are in place to protect your information in accordance with GDPR requirements.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">12. Children's Privacy</h2>
              <p className="text-muted-foreground leading-relaxed">
                PuntersForecast is not intended for users under the age of 16. We do not knowingly collect personal data from children. If you believe we have collected information from a child, please contact us immediately at admin@puntersforecast.com.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">13. Changes to This Policy</h2>
              <p className="text-muted-foreground leading-relaxed">
                We may update this Privacy Policy from time to time. We will notify you of significant changes by posting the new policy on this page and updating the "Last Updated" date. Your continued use of the platform after changes constitutes acceptance of the updated policy.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">14. Contact Us</h2>
              <p className="text-muted-foreground leading-relaxed">
                If you have any questions about this Privacy Policy or wish to exercise your GDPR rights, please contact us at:
              </p>
              <p className="font-mono mt-2">
                Email: admin@puntersforecast.com
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">15. Supervisory Authority</h2>
              <p className="text-muted-foreground leading-relaxed">
                If you believe we have not addressed your privacy concerns adequately, you have the right to lodge a complaint with your local data protection supervisory authority.
              </p>
            </section>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
