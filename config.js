/* Klientdesk – inställningar för den här installationen.
   Ändra direkt i GitHub: öppna filen och klicka på pennan uppe till höger.
   Inget här är hemligt (ingen nyckel eller lösenord). Hemligheten för måndagsjobbet
   ligger som GitHub-secret, aldrig i den här filen. */
window.CLIENT_DESK = {
  // Appregistreringen "Klientdesk" i Microsoft Entra (översiktssidan)
  clientId: '',          // Program-ID (klient), t.ex. '0a1b2c3d-…'
  tenantId: '',          // Katalog-ID (klientorganisation)

  // Administratörer som alltid har full åtkomst, med e-posten de loggar in med, t.ex. ['gabe@lennoxpr.se'].
  // Valfritt: fler administratörer och alla användare läggs till under Inställningar → Användare.
  admins: [],

  // SharePoint: webbplatsen och mappen som har en mapp per kund
  siteUrl: '',           // t.ex. 'https://lennox.sharepoint.com/sites/Kunder'
  library: '',           // dokumentbibliotekets namn; tomt = standardbiblioteket
  clientsFolder: '',     // mappens sökväg i biblioteket, t.ex. 'Kunder'

  // Måndagsjobbet
  calendarUser: '',      // vems kalender som läses, t.ex. 'gabe@lennoxpr.se'
  mondayTime: '08:00',   // svensk tid

  // Fortnox: appens Client-ID från Fortnox utvecklarportal (inte hemligt; hemligheten ligger i GitHub)
  fortnoxClientId: '',

  // Länkar
  appUrl: 'https://gabekarp.github.io/lennox-client-desk/',
  repo: 'gabekarp/lennox-client-desk'
};
