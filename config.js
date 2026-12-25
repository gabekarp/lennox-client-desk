/* Klientdesk – inställningar för den här installationen.
   Ändra direkt i GitHub: öppna filen och klicka på pennan uppe till höger.
   Inget här är hemligt (ingen nyckel eller lösenord). Hemligheterna för jobben
   ligger som GitHub-secrets, aldrig i den här filen.
   Kalender och tid för måndagsjobbet och Fortnox Client-ID ställs in i Klientdesk › Inställningar. */
window.CLIENT_DESK = {
  // Appregistreringen "Klientdesk" i Microsoft Entra (översiktssidan)
  clientId: '',          // Application (client) ID
  tenantId: '',          // Directory (tenant) ID

  // Administratörer som alltid har full åtkomst, med e-posten de loggar in med.
  // Fler administratörer och alla användare läggs till under Inställningar › Användare.
  admins: [],

  // SharePoint: webbplatsen och mappen som har en mapp per kund
  siteUrl: '',
  library: '',            // dokumentbibliotekets namn; tomt = standardbiblioteket
  clientsFolder: '',

  // Länkar
  appUrl: 'https://lennox-pr.github.io/lennox-client-desk/',
  repo: 'Lennox-PR/lennox-client-desk'
};
