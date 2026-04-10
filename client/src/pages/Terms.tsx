import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { usePageMeta } from "@/hooks/usePageMeta";

export default function Terms() {
  usePageMeta(
    "Terms of Service",
    "PuntersForecast terms of service. Your rights and responsibilities as a user of the platform.",
    "/terms"
  );
  return (
    <div className="container mx-auto py-8 px-4 max-w-4xl">
      <h1 className="text-3xl font-mono font-bold mb-6" data-testid="text-page-title">
        Terms of Service
      </h1>
      
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="font-mono">Last Updated: March 23, 2026</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6 text-sm">
            <section>
              <h2 className="text-xl font-mono font-bold mb-3">1. Acceptance of Terms</h2>
              <p className="text-muted-foreground leading-relaxed">
                By accessing and using PuntersForecast ("the Platform"), you agree to be bound by these Terms of Service ("Terms"). If you do not agree to these Terms, please do not use the Platform. We reserve the right to modify these Terms at any time, and your continued use constitutes acceptance of any changes.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">2. Description of Service</h2>
              <p className="text-muted-foreground leading-relaxed">
                PuntersForecast is a sports prediction platform where users make predictions on NBA, EPL, NFL, and MLB matches and compete against AI-generated predictions ("The Machine"). The Platform includes features such as match predictions, leaderboards, achievements, chat functionality, and social interactions.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">3. User Accounts</h2>
              <div className="space-y-3">
                <div>
                  <h3 className="font-mono font-semibold mb-2">3.1 Account Creation</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    You must provide accurate and complete information when creating an account. You are responsible for maintaining the confidentiality of your account credentials and for all activities that occur under your account.
                  </p>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">3.2 Age Requirement</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    You must be at least 16 years old to use the Platform. By creating an account, you confirm that you meet this age requirement.
                  </p>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">3.3 Account Security</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    You must notify us immediately of any unauthorized use of your account. We are not liable for any loss or damage arising from your failure to protect your account credentials.
                  </p>
                </div>
              </div>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">4. Acceptable Use Policy</h2>
              <p className="text-muted-foreground leading-relaxed mb-3">
                You agree not to:
              </p>
              <ul className="list-disc list-inside text-muted-foreground space-y-1 ml-4">
                <li>Use the Platform for any illegal purpose or in violation of any laws</li>
                <li>Post, share, or transmit any content that is abusive, harassing, defamatory, or offensive</li>
                <li>Use profanity, hate speech, or discriminatory language in usernames, messages, or any user-generated content</li>
                <li>Impersonate any person or entity, or falsely state or misrepresent your affiliation with any person or entity</li>
                <li>Attempt to manipulate the prediction system, rankings, or achievements through cheating or exploitation</li>
                <li>Use automated scripts, bots, or other automated means to access the Platform</li>
                <li>Interfere with or disrupt the Platform or servers or networks connected to the Platform</li>
                <li>Collect or store personal data about other users without their express permission</li>
                <li>Transmit any viruses, malware, or other malicious code</li>
                <li>Engage in any form of spam or unsolicited advertising</li>
              </ul>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">5. User-Generated Content</h2>
              <div className="space-y-3">
                <div>
                  <h3 className="font-mono font-semibold mb-2">5.1 Your Content</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    You retain ownership of any content you submit, post, or display on the Platform, including predictions, messages, and other communications. By posting content, you grant us a non-exclusive, worldwide, royalty-free license to use, display, and distribute your content on the Platform.
                  </p>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">5.2 Content Responsibility</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    You are solely responsible for your content and the consequences of posting it. We do not endorse any user-generated content and are not responsible for the accuracy, usefulness, or legality of such content.
                  </p>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">5.3 Content Moderation</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    We reserve the right to remove any content that violates these Terms or that we deem inappropriate, without prior notice. We also reserve the right to suspend or terminate accounts that repeatedly violate our content policies.
                  </p>
                </div>
              </div>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">6. Predictions, Competitions and Prizes</h2>
              <div className="space-y-3">
                <div>
                  <h3 className="font-mono font-semibold mb-2">6.1 Skill-Based Competition</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    PuntersForecast is a free, skill-based sports prediction platform. The Platform does not constitute gambling or betting of any kind. Competing on the Platform is free and no purchase is ever required to participate or win.
                  </p>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">6.2 Competition Rewards</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    Weekly and monthly competitions award the top-ranked user a Champion badge displayed on their profile, in chat, and on the leaderboard. Winners are determined by star count at the end of each competition period. We reserve the right to verify eligibility and withhold rewards from accounts that violate these Terms or where fraud is suspected.
                  </p>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">6.3 Prediction Accuracy</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    While we strive for accuracy, we do not guarantee the accuracy of match data, predictions, or results. You should not rely on Platform predictions for any real-world betting or financial decisions.
                  </p>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">6.4 Fair Play</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    We expect all users to compete fairly. Any attempts to manipulate rankings, achievements, or predictions through cheating, exploitation, or unfair means may result in account suspension or termination.
                  </p>
                </div>
              </div>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">7. Intellectual Property</h2>
              <p className="text-muted-foreground leading-relaxed">
                The Platform and its original content, features, and functionality are owned by PuntersForecast and are protected by international copyright, trademark, and other intellectual property laws. You may not copy, modify, distribute, sell, or lease any part of our Platform without our express written permission.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">8. Third-Party Services</h2>
              <p className="text-muted-foreground leading-relaxed">
                The Platform may contain links to third-party websites or services that are not owned or controlled by us. We have no control over and assume no responsibility for the content, privacy policies, or practices of any third-party services. You acknowledge and agree that we shall not be liable for any damage or loss caused by your use of any third-party services.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">9. Disclaimers and Limitations of Liability</h2>
              <div className="space-y-3">
                <div>
                  <h3 className="font-mono font-semibold mb-2">9.1 Service Availability</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    The Platform is provided "as is" and "as available" without warranties of any kind, either express or implied. We do not guarantee that the Platform will be available at all times or free from errors, viruses, or other harmful components.
                  </p>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">9.2 Limitation of Liability</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    To the maximum extent permitted by law, PuntersForecast shall not be liable for any indirect, incidental, special, consequential, or punitive damages, or any loss of profits or revenues, whether incurred directly or indirectly, or any loss of data, use, goodwill, or other intangible losses resulting from your use of the Platform.
                  </p>
                </div>
              </div>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">10. Account Termination</h2>
              <div className="space-y-3">
                <div>
                  <h3 className="font-mono font-semibold mb-2">10.1 Termination by You</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    You may delete your account at any time through the account settings page. Upon deletion, your personal data will be permanently removed within 30 days, subject to legal retention requirements.
                  </p>
                </div>

                <div>
                  <h3 className="font-mono font-semibold mb-2">10.2 Termination by Us</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    We reserve the right to suspend or terminate your account at any time, with or without notice, for any violation of these Terms or for any other reason we deem necessary to protect the Platform and its users.
                  </p>
                </div>
              </div>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">11. Privacy</h2>
              <p className="text-muted-foreground leading-relaxed">
                Your use of the Platform is also governed by our Privacy Policy, which explains how we collect, use, and protect your personal data. By using the Platform, you consent to the collection and use of your information as described in the Privacy Policy.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">12. Changes to Service</h2>
              <p className="text-muted-foreground leading-relaxed">
                We reserve the right to modify or discontinue, temporarily or permanently, the Platform or any features or portions thereof without prior notice. We shall not be liable for any modification, suspension, or discontinuance of the Platform.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">13. Governing Law</h2>
              <p className="text-muted-foreground leading-relaxed">
                These Terms shall be governed by and construed in accordance with applicable laws, without regard to conflict of law provisions. Any disputes arising from these Terms or your use of the Platform shall be resolved through good faith negotiation.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">14. Dispute Resolution</h2>
              <p className="text-muted-foreground leading-relaxed">
                If you have any concerns or disputes regarding the Platform, please contact us first at admin@puntersforecast.com to seek a resolution. We will make every effort to resolve your concerns in a timely and fair manner.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">15. Severability</h2>
              <p className="text-muted-foreground leading-relaxed">
                If any provision of these Terms is held to be invalid or unenforceable, the remaining provisions shall remain in full force and effect. The invalid or unenforceable provision shall be replaced with a valid provision that most closely matches the intent of the original.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">16. Contact Information</h2>
              <p className="text-muted-foreground leading-relaxed">
                If you have any questions about these Terms of Service, please contact us at:
              </p>
              <p className="font-mono mt-2">
                Email: admin@puntersforecast.com
              </p>
            </section>

            <section>
              <h2 className="text-xl font-mono font-bold mb-3">17. Entire Agreement</h2>
              <p className="text-muted-foreground leading-relaxed">
                These Terms, together with our Privacy Policy, constitute the entire agreement between you and PuntersForecast regarding your use of the Platform and supersede all prior agreements and understandings.
              </p>
            </section>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
