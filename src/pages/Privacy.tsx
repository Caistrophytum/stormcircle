import { Bullets, Email, LegalPage, Section } from "@/components/legal/LegalPage";

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy" path="/privacy" description="What StormCircle.net and the StormCircle Discord bot collect, why, and how long it is kept.">
      <Section title="The short version">
        <p>We collect only what StormCircle needs to work. We don't sell your personal data, and we don't use advertising trackers.</p>
      </Section>

      <Section title="Your account">
        <p>When you create an account, we store:</p>
        <Bullets items={[
          "Your email address, username and password. The password is stored securely and we can't read it.",
          "Your badge, such as a verified meteorologist badge, and whether you've applied for one.",
          "Your home city and its map position. If you use Locate Me, we store your device's position, which we use to match warnings to where you are.",
          "Your notification settings, the notifications we've sent you, and, if you turn on push notifications, a device address that lets us reach your browser.",
          "When you last used the site, so we can stop notifications to devices that are no longer used.",
        ]} />
      </Section>

      <Section title="Community chat">
        <p>Chat messages are saved with your username, badge and the time. If you attach a location to a report, we save that position too. Other visitors can see your messages.</p>
      </Section>

      <Section title="Who's online and visitor count">
        <p>While the site is open, your browser tells our servers it's online so we can show a live count of people online. We don't store this. For the all-time visitor count, your browser keeps a random ID that isn't linked to your account. We store that ID with the dates it was first and last seen.</p>
      </Section>

      <Section title="Contact and meteorologist forms">
        <p>Messages you send through the contact form or the meteorologist application are delivered to our inbox by EmailJS, an email delivery service. They include whatever you write, plus your name and email if you enter them. We also send account emails, like sign-up confirmations and password resets, from noreply@stormcircle.net.</p>
      </Section>

      <Section title="Visitor statistics and cookies">
        <p>Our hosting provider, Lovable, counts visits for us. It uses no cookies, stores nothing on your device, doesn't keep IP addresses and doesn't identify you. It records the pages visited, where visitors came from, their country, browser, operating system and device type, how long they stay, how fast pages load, errors, and which buttons and links are clicked. We record clicks and other actions for every visitor, unless your browser sends a Global Privacy Control signal. Detailed data is kept for 90 days and daily summaries for a year. Lovable collects this data for us. <a href="https://lovable.dev/privacy" target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">Lovable's privacy policy</a> explains how it handles it.</p>
        <p>Our hosting provider also sets one strictly necessary cookie. It makes sure every page you load comes from the same version of the site. It holds no information about you and expires within 7 days.</p>
        <p>Your browser also keeps your sign-in session and a few settings, such as your units and news ticker choices, on your own device.</p>
      </Section>

      <Section title="Weather, maps and location services">
        <p>To show weather, warnings, radar and maps, your browser or our servers send place names or map positions to these services:</p>
        <Bullets items={[
          "Open-Meteo, for weather, air quality and place search.",
          "The US National Weather Service and NOAA, and MeteoAlarm, for official warnings.",
          "RainViewer and Iowa State University's Mesonet, for radar.",
          "Esri, for map backgrounds.",
          "BigDataCloud, to turn your position into a city name when you use Locate Me.",
          "Google Fonts, for the site's lettering.",
        ]} />
        <p>When your browser contacts these services directly, they can see your IP address, like any website you visit.</p>
      </Section>

      <Section title="The Discord bot">
        <Bullets items={[
          "When you use /stormcircle, the bot receives the location you type and your Discord user ID.",
          "Your Discord user ID is used only to limit how many requests you can make per minute. It's kept briefly in memory and not saved.",
          "The location text is sent to Open-Meteo to find the place and its weather. Warnings come from the warning data StormCircle already stores.",
          "Results for a location are kept for about 2 minutes so repeated requests are faster.",
          "The bot doesn't read your messages or any other server or channel data.",
        ]} />
      </Section>

      <Section title="How long we keep data">
        <Bullets items={[
          "Account and profile details: until you delete your account in the Account Center.",
          "Chat messages: about 2 hours. Automated weather posts: 7 days.",
          "Notifications: 30 days.",
          "Push notification device addresses: removed after 90 days unused, or sooner if you stop using the site for 7 days or more.",
          "Records of emails we've sent: 30 days.",
          "Discord bot results: about 2 minutes.",
        ]} />
      </Section>

      <Section title="Your choices and rights">
        <p>You can change your profile and notification settings, or delete your account, in the Account Center. To ask for a copy of your data or for it to be deleted, email <Email />.</p>
      </Section>

      <Section title="Selling data">
        <p>We don't sell your personal data, and we don't share it for advertising.</p>
      </Section>

      <Section title="Children">
        <p>StormCircle isn't meant for children under 13, and they shouldn't use it.</p>
      </Section>

      <Section title="Changes and contact">
        <p>If we change this policy, we'll update the date at the top. Questions? Email <Email />.</p>
      </Section>
    </LegalPage>
  );
}
