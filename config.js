/* Klientdesk – inställningar för den här installationen.
   Ändra direkt i GitHub: öppna filen och klicka på pennan uppe till höger.
   Inget här är hemligt (ingen nyckel eller lösenord). Hemligheterna för jobben
   ligger som GitHub-secrets, aldrig i den här filen.
   Kalender och tid för måndagsjobbet och Fortnox Client-ID ställs in i Klientdesk › Inställningar. */
window.CLIENT_DESK = {
  // Appregistreringen "Klientdesk" i Microsoft Entra (översiktssidan)
  clientId: '801cacf7-2b63-435a-97ce-757b9c67683e',          // Application (client) ID
  tenantId: '02022748-1bc7-48d4-b46c-1f822f81fcf8',          // Directory (tenant) ID

  // Administratörer som alltid har full åtkomst, med e-posten de loggar in med.
  // Fler administratörer och alla användare läggs till under Inställningar › Användare.
  admins: ['karin.ander@lennoxpr.se'],

  // SharePoint: webbplatsen och mappen som har en mapp per kund
  siteUrl: 'https://lennoxpr.sharepoint.com/sites/LennoxPR',
  library: '',            // dokumentbibliotekets namn; tomt = standardbiblioteket
  clientsFolder: '2. Kunder',

  // Länkar
  appUrl: 'https://lennox-pr.github.io/lennox-client-desk/',
  repo: 'Lennox-PR/lennox-client-desk'
};
