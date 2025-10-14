import { Card, CardContent } from "@/components/ui/card";
import { Link } from "wouter";

export default function Terms() {
  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-terms-title">
        Terms of Service
      </h1>

      <Card className="mb-6">
        <CardContent className="pt-6 space-y-6 text-sm">
          <section>
            <p className="text-muted-foreground mb-4">
              <strong>Last Updated: October 13, 2025</strong>
            </p>
            <p className="text-muted-foreground">
              Welcome to PuntersForecast! These Terms of Service ("Terms") govern your use of our sports prediction platform. By creating an account or using our service, you agree to these Terms.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">1. Acceptance of Terms</h2>
            <div className="text-muted-foreground">
              <p>
                By accessing or using PuntersForecast, you agree to be bound by these Terms and our <Link href="/privacy" className="text-primary underline">Privacy Policy</Link>. If you do not agree, you may not use the service.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">2. Eligibility</h2>
            <div className="text-muted-foreground space-y-2">
              <p>You must be at least 16 years old to use PuntersForecast. By using the service, you represent and warrant that:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>You are at least 16 years of age</li>
                <li>You have the legal capacity to enter into these Terms</li>
                <li>All information you provide is accurate and complete</li>
              </ul>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">3. Account Registration and Security</h2>
            <div className="text-muted-foreground space-y-2">
              <p>When you create an account:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>You must provide accurate and current information</li>
                <li>You are responsible for maintaining account security</li>
                <li>You must not share your account credentials</li>
                <li>You must notify us immediately of unauthorized access</li>
                <li>You are responsible for all activities under your account</li>
              </ul>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">4. Service Description</h2>
            <div className="text-muted-foreground space-y-2">
              <p>PuntersForecast provides:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>AI-generated sports predictions for NBA and EPL matches</li>
                <li>A platform for users to make their own predictions</li>
                <li>Social features including chat, following, and leaderboards</li>
                <li>Achievement and ranking systems based on prediction accuracy</li>
              </ul>
              <p className="mt-3 font-semibold text-foreground">Important Disclaimers:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Predictions are for entertainment purposes only</li>
                <li>We do not provide gambling or betting services</li>
                <li>Past prediction accuracy does not guarantee future results</li>
                <li>No financial advice is provided through our service</li>
              </ul>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">5. User Conduct and Acceptable Use</h2>
            <div className="text-muted-foreground space-y-2">
              <p>You agree not to:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Post offensive, abusive, or harassing content</li>
                <li>Impersonate others or provide false information</li>
                <li>Spam, advertise, or solicit other users</li>
                <li>Attempt to hack, disrupt, or compromise the service</li>
                <li>Use automated tools (bots, scrapers) without permission</li>
                <li>Violate any applicable laws or regulations</li>
                <li>Share or encourage illegal gambling or betting</li>
                <li>Manipulate rankings or achievements through cheating</li>
              </ul>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">6. Content Ownership and License</h2>
            <div className="text-muted-foreground space-y-2">
              <h3 className="font-semibold text-foreground mb-2">Your Content</h3>
              <p>You retain ownership of content you post (predictions, chat messages, profile information). By posting, you grant us a worldwide, royalty-free license to use, display, and distribute your content as necessary to operate the service.</p>
              
              <h3 className="font-semibold text-foreground mt-3 mb-2">Our Content</h3>
              <p>All AI predictions, platform design, code, and materials are owned by PuntersForecast or our licensors. You may not copy, modify, or distribute our content without permission.</p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">7. AI Predictions and "The Machine"</h2>
            <div className="text-muted-foreground space-y-2">
              <p>Our AI system ("The Machine"):</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Uses machine learning to generate sports predictions</li>
                <li>Continuously learns and improves from past results</li>
                <li>Makes no guarantees of accuracy</li>
                <li>Should not be used as the sole basis for betting decisions</li>
              </ul>
              <p className="mt-3 font-semibold text-foreground">
                We explicitly disclaim responsibility for any financial losses resulting from reliance on our predictions.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">8. Intellectual Property</h2>
            <div className="text-muted-foreground">
              <p>
                The PuntersForecast name, logo, design, and all related intellectual property are protected by copyright, trademark, and other laws. You may not use our branding without written permission.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">9. Termination</h2>
            <div className="text-muted-foreground space-y-2">
              <p>We may suspend or terminate your account if you:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Violate these Terms</li>
                <li>Engage in fraudulent or illegal activity</li>
                <li>Harm other users or the platform</li>
              </ul>
              <p className="mt-2">
                You may delete your account at any time through <Link href="/settings/privacy" className="text-primary underline">Privacy Settings</Link>. Upon termination, your right to use the service ceases immediately.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">10. Disclaimer of Warranties</h2>
            <div className="text-muted-foreground space-y-2">
              <p className="font-semibold text-foreground">
                THE SERVICE IS PROVIDED "AS IS" WITHOUT WARRANTIES OF ANY KIND.
              </p>
              <p className="mt-2">We disclaim all warranties, including:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Merchantability or fitness for a particular purpose</li>
                <li>Accuracy, reliability, or completeness of predictions</li>
                <li>Uninterrupted or error-free service</li>
                <li>Security or freedom from viruses</li>
              </ul>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">11. Limitation of Liability</h2>
            <div className="text-muted-foreground space-y-2">
              <p className="font-semibold text-foreground">
                TO THE MAXIMUM EXTENT PERMITTED BY LAW, PUNTERSFORECAST SHALL NOT BE LIABLE FOR:
              </p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Indirect, incidental, or consequential damages</li>
                <li>Loss of profits, data, or goodwill</li>
                <li>Damages resulting from reliance on predictions</li>
                <li>User content or conduct</li>
              </ul>
              <p className="mt-2">
                Our total liability shall not exceed the amount you paid to use the service in the past 12 months (currently $0 as the service is free).
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">12. Indemnification</h2>
            <div className="text-muted-foreground">
              <p>
                You agree to indemnify and hold harmless PuntersForecast from any claims, damages, or expenses arising from your use of the service, violation of these Terms, or infringement of any rights of others.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">13. Third-Party Services</h2>
            <div className="text-muted-foreground">
              <p>
                Our service integrates with third-party providers (ESPN for match data, Groq for AI, etc.). We are not responsible for third-party content, availability, or practices. Your use of third-party services is subject to their own terms.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">14. Modifications to Service and Terms</h2>
            <div className="text-muted-foreground space-y-2">
              <p>We reserve the right to:</p>
              <ul className="list-disc list-inside ml-4 mt-2 space-y-1">
                <li>Modify or discontinue the service at any time</li>
                <li>Update these Terms with notice to users</li>
                <li>Change features, pricing, or availability</li>
              </ul>
              <p className="mt-2">
                Continued use after changes constitutes acceptance of modified Terms.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">15. Dispute Resolution and Governing Law</h2>
            <div className="text-muted-foreground space-y-2">
              <p>These Terms are governed by the laws of [Your Jurisdiction], without regard to conflict of law principles.</p>
              <p className="mt-2">
                Any disputes shall be resolved through binding arbitration in accordance with [Arbitration Rules], except where prohibited by law. You waive the right to participate in class actions.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">16. Severability</h2>
            <div className="text-muted-foreground">
              <p>
                If any provision of these Terms is found to be unenforceable, the remaining provisions shall remain in full effect.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-mono font-bold mb-3">17. Contact Information</h2>
            <div className="text-muted-foreground">
              <p>For questions about these Terms, contact us at:</p>
              <p className="mt-2 font-mono">
                Email: legal@puntersforecast.com
              </p>
              <p className="mt-2">
                PuntersForecast<br />
                [Your Company Address]
              </p>
            </div>
          </section>

          <section className="pt-4 border-t">
            <p className="text-xs text-muted-foreground">
              By using PuntersForecast, you acknowledge that you have read, understood, and agree to be bound by these Terms of Service.
            </p>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
