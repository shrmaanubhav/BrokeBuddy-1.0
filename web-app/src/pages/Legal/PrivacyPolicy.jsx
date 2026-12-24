import LegalPage from "./LegalPage";

const sections = [
  {
    title: "Introduction",
    content: (
      <>
        <p>
          BrokeBuddy is a personal finance assistant designed to help users
          automatically track, organize, and understand their expenses. Our
          service combines account authentication, email processing, and expense
          parsing to create a simpler and more useful financial overview. It is
          available as a website (sign in with Google) and as an Android app
          (sign in with your mobile number). Accounts on the two are separate.
        </p>
        <blockquote>
          <strong>Important:</strong> BrokeBuddy only requests read-only Gmail
          access after you explicitly consent. We process only bank or payment
          transaction confirmation emails for expense extraction, we never send,
          delete, modify, or compose emails, and Gmail data is never used for
          advertising. In the Android app, reading bank SMS is off until you turn
          it on; messages are read on your phone and the SMS text is never
          uploaded.
        </blockquote>
      </>
    ),
  },
  {
    title: "Information We Collect",
    content: (
      <ul>
        <li>
          Google account information such as your name, email address, and
          profile picture when you sign in with Google.
        </li>
        <li>
          Gmail transaction confirmation emails that you choose to allow the app
          to access for expense extraction.
        </li>
        <li>
          In the Android app: your mobile number, used to sign in, and the name
          you enter.
        </li>
        <li>
          In the Android app, only if you turn on bank SMS import: the details of
          completed payments found in SMS from supported banks (amount, whether
          money was spent or received, date, payee name or UPI ID, and the
          bank&apos;s reference number). The SMS text itself is not collected.
        </li>
        <li>
          Parsed transaction information such as merchant name, amount, date,
          UPI reference, and inferred category.
        </li>
        <li>
          User-created data such as manual transactions, merchant nicknames,
          budget settings, and other preferences entered into the service.
        </li>
        <li>
          Your conversations with BUD, the in-app assistant: the messages you
          send and its replies.
        </li>
      </ul>
    ),
  },
  {
    title: "How We Use Your Information",
    content: (
      <ul>
        <li>To authenticate your account and keep your sign-in secure.</li>
        <li>
          To identify and process transaction confirmation emails for expense
          extraction and categorization.
        </li>
        <li>To generate analytics and spending insights for your account.</li>
        <li>To support budget planning and expense organization features.</li>
        <li>
          To answer your questions in BUD and, only when you confirm, to add or
          change transactions and budgets on your behalf.
        </li>
        <li>To improve the reliability, functionality, and overall experience of the service.</li>
      </ul>
    ),
  },
  {
    title: "Gmail API Usage",
    content: (
      <ul>
        <li>Gmail access is requested only after explicit user consent.</li>
        <li>
          BrokeBuddy requests read-only Gmail access and does not send, delete,
          modify, or compose emails.
        </li>
        <li>
          The application identifies and processes bank or payment transaction
          confirmation emails to extract expenses.
        </li>
        <li>
          Personal emails that are unrelated to financial transactions are not
          intentionally processed or stored for expense extraction purposes.
        </li>
        <li>Gmail data is never used for advertising or promotional targeting.</li>
      </ul>
    ),
  },
  {
    title: "Google API Services User Data",
    content: (
      <p>
        BrokeBuddy&apos;s use and transfer of information received from Google
        APIs adheres to the Google API Services User Data Policy, including the
        Limited Use requirements.
      </p>
    ),
  },
  {
    title: "Android App: Mobile Number Sign-in",
    content: (
      <ul>
        <li>
          The Android app signs you in with your mobile number. Firebase
          Authentication, a Google service, sends the one-time code by SMS and
          confirms it.
        </li>
        <li>
          Your mobile number is stored with your BrokeBuddy account to identify
          you. It is not used for marketing.
        </li>
      </ul>
    ),
  },
  {
    title: "Android App: Bank SMS",
    content: (
      <ul>
        <li>
          Bank SMS import is optional and off by default. The app asks for
          Android&apos;s SMS permission only after you turn it on, and explains
          what is read first.
        </li>
        <li>
          Only messages from supported bank and card sender IDs (currently State
          Bank of India, Union Bank of India and slice) are read. All other messages, including
          personal ones, are skipped on your phone without being processed,
          stored or sent.
        </li>
        <li>
          Bank messages are read on your phone. Only the details of completed
          payments are sent to BrokeBuddy: amount, whether money was spent or
          received, date, payee name or UPI ID, and the bank&apos;s reference
          number (used so a payment is not imported twice). The SMS text never
          leaves your phone. One-time passwords, failed payments, payment
          requests and promotional messages are ignored.
        </li>
        <li>
          SMS data is used only to show your transactions and insights in
          BrokeBuddy. It is never sold, shared with advertisers or used for
          advertising.
        </li>
        <li>
          You can turn SMS import off at any time in the app (Account → Bank
          SMS import), delete every transaction imported from SMS, or remove the
          SMS permission in Android settings.
        </li>
      </ul>
    ),
  },
  {
    title: "BUD Assistant",
    content: (
      <ul>
        <li>
          When you chat with BUD, your message and the transaction or budget
          details needed to answer it are sent to Groq, the AI provider that
          generates BUD&apos;s replies.
        </li>
        <li>
          BUD can only see your own data. It never adds, changes or deletes
          anything until you confirm it in the app.
        </li>
        <li>
          Conversations are saved so you can return to them. You can delete
          any conversation from the chat history.
        </li>
      </ul>
    ),
  },
  {
    title: "Data Storage",
    content: (
      <p>
        Account data, transaction information, and related preferences are stored
        securely using reasonable industry-standard security practices and
        access controls appropriate for the operation of the service.
      </p>
    ),
  },
  {
    title: "Data Retention",
    content: (
      <p>
        We retain account and transaction data for as long as your account
        exists. When you delete your account, it is removed from our database
        together with all its data: transactions (including those imported from
        email or SMS), nicknames, budgets, BUD conversations and sign-in
        sessions.
      </p>
    ),
  },
  {
    title: "Deleting Your Account",
    content: (
      <>
        <ul>
          <li>
            Android app: open Account (tap your initial on the Home screen),
            then tap Delete account and confirm.
          </li>
          <li>Website: use the Delete account option in your account menu.</li>
          <li>
            If you can no longer sign in, email{" "}
            <a href="mailto:brokebuddy.support@gmail.com">brokebuddy.support@gmail.com</a>{" "}
            with the email address or mobile number of your account. We will
            confirm the request comes from you, then delete the account.
          </li>
        </ul>
        <p>
          Deletion is permanent. Firebase Authentication may keep its own record
          of the mobile number you signed in with, under Google&apos;s policies.
        </p>
      </>
    ),
  },
  {
    title: "Data Sharing",
    content: (
      <p>
        BrokeBuddy does not sell, rent, or share your personal or financial data
        with advertisers. We only share information where it is necessary to
        operate the service: with Google for authentication and Gmail access,
        with Google Firebase for mobile number sign-in, with Groq to generate
        BUD&apos;s replies, and with trusted infrastructure providers that help
        host and maintain the application.
      </p>
    ),
  },
  {
    title: "User Rights",
    content: (
      <ul>
        <li>You may disconnect your Google account at any time.</li>
        <li>You may turn off bank SMS import and delete SMS-imported data at any time.</li>
        <li>
          You may delete your account and associated data yourself, or ask us
          to (see Deleting Your Account).
        </li>
        <li>You may request removal or correction of stored financial data.</li>
        <li>You may contact support for questions or requests related to your data.</li>
      </ul>
    ),
  },
  {
    title: "Security",
    content: (
      <p>
        We use HTTPS, authentication safeguards, and other reasonable security
        measures to protect your data. However, no method of transmission or
        storage is completely infallible, and you should take appropriate care
        when managing your account access.
      </p>
    ),
  },
  {
    title: "Third-Party Services",
    content: (
      <p>
        BrokeBuddy uses Google OAuth and the Gmail API to provide account access
        and transaction email processing features, Google Firebase
        Authentication for mobile number sign-in in the Android app, and Groq
        for the BUD assistant. These services are governed by their own terms
        and privacy practices.
      </p>
    ),
  },
  {
    title: "Contact",
    content: (
      <p>
        For privacy-related questions or requests, please contact us at
        <a href="mailto:brokebuddy.support@gmail.com"> brokebuddy.support@gmail.com</a>.
      </p>
    ),
  },
];

export default function PrivacyPolicy() {
  return (
    <LegalPage
      title="Privacy Policy"
      lastUpdated="December 2026"
      intro="This Privacy Policy explains what information BrokeBuddy collects, how it is used, and the choices available to you when using our service."
      sections={sections}
    />
  );
}
