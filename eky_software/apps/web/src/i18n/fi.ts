function formatFinnishList(items: readonly string[]): string {
  if (items.length < 2) {
    return items[0] ?? '';
  }

  return `${items.slice(0, -1).join(', ')} ja ${items.at(-1)}`;
}

export const uiText = {
  layout: {
    appMode: 'Paikallinen käyttöliittymä',
    collapseSidebar: 'Sulje päävalikko',
    companyNavigation: 'Yritys',
    currentRuntimeMode: 'Nykyinen ajotila',
    expandSidebar: 'Avaa päävalikko',
    localBackend: 'Paikallinen backend',
    modules: 'Moduulit',
    operationalLogFailure:
      'Lokituksessa havaittiin häiriö. Osa teknisistä tapahtumista voi puuttua.',
    primaryNavigation: 'Päätoiminnot',
  },
  modules: {
    activity: 'Tapahtumat',
    diagnostics: 'Diagnostiikka',
    companySettings: 'Oma yritys',
    customers: 'Asiakkaat',
    workReports: 'Työraportit',
    invoicing: 'Laskutus',
  },
  workReports: {
    fetch: {
      start: 'Hae raportit', cancel: 'Keskeytä haku', check: 'Tarkista haun tila',
      phases: {
        checking: 'Tarkistetaan haun tilaa…', preparing: 'Valmistellaan hakua…', starting: 'Käynnistetään hakua…',
        cancelling: 'Pyydetään haun keskeytystä…', unknown: 'Haun tilaa ei saatu päivitettyä.',
        missing: 'Tämän haun tilaa ei ole saatavilla.', prepareFailed: 'Haun valmistelu ei onnistunut. Voit yrittää uudelleen.',
        permitInvalid: 'Hakua ei voitu käynnistää. Aloita haku uudelleen.', unavailable: 'Haku ei ole juuri nyt käytettävissä.',
        forbidden: 'Raporttien haku ei ole käytettävissä tässä työtilassa.', changed: 'Työtila vaihtui. Avaa raporttinäkymä uudelleen.',
      },
      states: { running: 'Haetaan raportteja…', stopping: 'Hakua pysäytetään…', stopped: 'Haku pysäytettiin.',
        completed: 'Haku valmistui.', failed: 'Haku päättyi virheeseen.' },
      lastConfirmed: 'Viimeisin vahvistettu tila',
      writePending: 'Viimeisen raportin tallennustulosta selvitetään.',
      cancelError: 'Haun keskeyttämisen aikana ilmeni tallennushäiriö.',
      counts: (added: number, duplicates: number) => `Uusia tallennettuja raportteja ${added}. Aiemmin vastaanotettuja ${duplicates}.`,
      reasons: {
        WR_FETCH_CANCELLED: 'Keskeytys pyydettiin.', WR_FETCH_TIME_LIMIT: 'Haun aikaraja täyttyi.',
        WR_FETCH_REQUEST_LIMIT: 'Haun pyyntömäärän turvaraja täyttyi.', WR_FETCH_REPORT_LIMIT: 'Haun raporttimäärän turvaraja täyttyi.',
        WR_FETCH_CONTEXT_ENDED: 'Työtila tai istunto sulkeutui.', WR_FETCH_AUTH_REQUIRED: 'Kirjaudu pilveen uudelleen.',
        WR_FETCH_ACCESS_DENIED: 'Oikeus raporttien hakuun puuttuu. Ota yhteys ylläpitoon.',
        WR_FETCH_SOURCE_MISMATCH: 'Pilvilähde ei vastaa työtilan yritysparia. Tarkista sidonta.',
        WR_FETCH_VERSION_UNSUPPORTED: 'EKY-versio ei tue saatua raporttimuotoa. Tarkista päivitykset.',
        WR_FETCH_RESPONSE_INVALID: 'Pilvipalvelun vastausta ei voitu vahvistaa. Ota yhteys ylläpitoon.',
        WR_FETCH_REPORT_INVALID: 'Raportin tiedot eivät vastaa tuettua muotoa. Ota yhteys ylläpitoon.',
        WR_FETCH_RATE_LIMITED: 'Pilvipalvelun pyyntöraja täyttyi. Yritä myöhemmin uudelleen.',
        WR_FETCH_NETWORK_FAILED: 'Yhteys pilvipalveluun katkesi. Tarkista verkkoyhteys.',
        WR_FETCH_PAGE_TIMEOUT: 'Raporttisivun odotusaika päättyi. Tarkista verkkoyhteys.',
        WR_FETCH_SERVICE_UNAVAILABLE: 'Pilvipalvelu ei ole saatavilla. Yritä myöhemmin uudelleen.',
        WR_FETCH_CURSOR_INVALID: 'Raporttihaun sivutusta ei voitu jatkaa. Ota yhteys ylläpitoon.',
        WR_FETCH_ORIGINAL_CONFLICT: 'Raportin alkuperäiset tiedot poikkeavat aiemmista. Ota yhteys ylläpitoon.',
        WR_FETCH_STORAGE_FULL: 'Vapauta paikallista levytilaa ennen seuraavaa hakua.',
        WR_FETCH_LOCAL_SAVE_FAILED: 'Paikallisen tallennuksen tulosta ei voitu käsitellä. Tarkista diagnostiikka.',
        WR_FETCH_INTERNAL_ERROR: 'Raporttihaussa ilmeni häiriö. Tarkista diagnostiikka tai ota yhteys ylläpitoon.',
      },
    },
    all: 'Kaikki',
    groups: { unhandled: 'Käsittelemättömät', handled: 'Käsitellyt' },
    states: { unhandled: 'Käsittelemätön', handled: 'Käsitelty' },
    sorts: {
      cloudReceivedAtDesc: 'Uusin ensin',
      cloudReceivedAtAsc: 'Vanhin ensin',
      titleAsc: 'Raportin nimi A–Ö',
      siteAsc: 'Kohde A–Ö',
    },
    search: 'Hae työraportteja',
    filter: 'Käsittelysuodatin',
    sort: 'Lajittelu',
    pageSize: 'Rivejä sivulla',
    previous: 'Edellinen',
    next: 'Seuraava',
    page: (page: number, last: number) => `Sivu ${page} / ${last}`,
    title: 'Raportin nimi',
    site: 'Kohde',
    cloudArrival: 'Saapunut pilveen',
    reportId: 'Raportin tunniste',
    cloudReceipt: 'Vastaanotettu pilveen',
    localImport: 'Tuotu desktopiin',
    handlingState: 'Käsittelytila',
    workingCopy: 'Toimiston työversio',
    original: 'Alkuperäinen',
    openOriginal: 'Näytä alkuperäinen',
    originalHeading: 'Työntekijän alkuperäinen raportti — vain luku',
    backToList: 'Takaisin työraportteihin',
    backToReport: 'Takaisin raporttiin',
    author: 'Tekijä',
    address: 'Osoite',
    organization: 'Taloyhtiö / isännöintitoimisto',
    officeMessage: 'Työntekijän viesti',
    noMessage: 'Ei työntekijän viestiä.',
    officeNotes: 'Toimiston lisätiedot',
    noNotes: 'Ei toimiston lisätietoja.',
    period: 'Työjakso',
    totalHours: 'Kirjattu työaika',
    materialSummary: 'Tarvikekooste',
    entries: 'Kirjaukset',
    entry: (number: number) => `Kirjaus ${number}`,
    quantity: 'Määrä',
    material: 'Tarvike',
    loading: 'Ladataan työraportteja…',
    loadingReport: 'Avataan raporttia…',
    noMatches: 'Ei hakua vastaavia työraportteja',
    invalidSearch: 'Hakuteksti on liian pitkä tai sisältää merkkejä, joita ei voi hakea.',
    listError: 'Työraportteja ei voitu ladata.',
    inconsistentList: 'Raporttilista muuttui lukemisen aikana.',
    detailError: 'Työraporttia ei voitu avata.',
    originalError: 'Alkuperäistä raporttia ei voitu avata. Voit yrittää avaamista uudelleen tai palata raporttiin.',
    notFound: 'Työraporttia ei löytynyt.',
    forbidden: 'Työraporttien lukemiseen ei ole oikeutta.',
    unavailable: 'Työraportit eivät ole käytettävissä tässä työtilassa.',
    contextChanged: 'Työtila on muuttunut. Avaa työraportit uudelleen.',
    reopen: 'Avaa työraportit uudelleen',
    retry: 'Yritä uudelleen',
    pdf: {
      open: 'Avaa PDF',
      preparing: 'Valmistellaan PDF:ää…',
      opened: 'PDF avattu.',
      saveBlocked: 'PDF:ää ei voitu avata. Tarkista raportin tallennustila ja korjaa mahdolliset virheet.',
      revisionConflict: 'Raportti on muuttunut. Palaa työraporttilistaan ja avaa raportti uudelleen.',
      forbidden: 'PDF:n avaamiseen ei ole oikeutta.',
      notFound: 'Työraporttia ei löytynyt. Palaa työraporttilistaan.',
      unavailable: 'PDF ei ole juuri nyt käytettävissä. Kokeile hetken kuluttua uudelleen.',
      failed: 'PDF:n avaamista ei voitu vahvistaa. Voit yrittää uudelleen.',
      export: {
        save: 'Tallenna PDF',
        saving: 'PDF:n tallennus on kesken…',
        saved: 'PDF tallennettu.',
        savedCleanupPending: 'PDF tallennettu, mutta väliaikaistiedoston siivous jäi kesken.',
        cancelled: 'PDF:n tallennus peruttiin.',
        forbidden: 'PDF:n tallentamiseen ei ole oikeutta.',
        invalidRequest: 'PDF:n tallennuspyyntö ei kelpaa. Avaa PDF uudelleen.',
        invalidHandle: 'PDF ei ole enää avoinna. Avaa PDF uudelleen ennen tallennusta.',
        unavailable: 'PDF:n tallennus ei ole juuri nyt käytettävissä. Kokeile hetken kuluttua uudelleen.',
        exists: 'Tiedosto on jo olemassa. Valitse toinen tiedostonimi.',
        unsupportedDestination: 'PDF:ää ei voi tallentaa tähän sijaintiin. Valitse toinen sijainti.',
        failed: 'PDF:n tallennus epäonnistui.',
        outcomeUnknown: 'PDF:n tallennusta ei voitu vahvistaa. Tarkista, syntyikö tiedosto, ennen kuin yrität uudelleen.',
      },
    },
    editor: {
      open: 'Muokkaa',
      opening: 'Valmistellaan poistumista…',
      leaveBlocked: 'Poistuminen odottaa muutosten tallentamista tai selvittämistä.',
      cancelLeave: 'Peru poistuminen',
      localVersion: 'Toimiston työversion muokkaus',
      siteName: 'Kohteen nimi',
      date: 'Työpäivä',
      description: 'Työn kuvaus',
      hours: 'Tunnit',
      unit: 'Yksikkö',
      addEntry: 'Lisää kirjaus',
      removeEntry: 'Poista kirjaus',
      confirmEntryRemoval: 'Poista kirjaus ja sen tarvikkeet?',
      addMaterial: 'Lisää tarvike',
      removeMaterial: 'Poista tarvike',
      confirmMaterialRemoval: 'Poista tarvikerivi?',
      mark: { unhandled: 'Palauta käsittelemättömäksi', handled: 'Merkitse käsitellyksi' },
      sections: { workingCopy: 'Raportin sisältö', officeNotes: 'Toimiston lisätiedot', handlingState: 'Käsittelymerkintä' },
      waiting: 'Odottaa tallennusta',
      saving: 'Tallennetaan…',
      marking: 'Käsittelymerkintää tallennetaan…',
      saved: 'Tallennettu',
      notesSaved: 'Lisätiedot tallennettu',
      invalid: 'Tarkista merkityt kentät.',
      checking: 'Tallennuksen tulosta selvitetään…',
      unresolved: 'Tallennusta ei voitu varmistaa.',
      markingUnresolved: 'Käsittelymerkinnän tallennusta ei voitu varmistaa.',
      mutationConflict: 'Tallennusta ei voitu yhdistää tähän muokkaukseen. Muutoksesi ovat edelleen näkymässä.',
      paused: 'Aiempi tallennus on suljettu. Uudemmat muutokset odottavat tallennusta.',
      conflict: 'Raportista on uudempi tallennus tai aiempi muutos ei ole tallessa. Kirjoittamasi muutokset säilyvät näkymässä.',
      readCurrent: 'Katso tallennettu versio',
      acceptCurrent: 'Ota tallennettu versio käyttöön',
      confirmCurrent: 'Korvataanko tämän osan tallentamattomat muutokset tallennetulla versiolla?',
      check: 'Tarkista tallennus',
      close: 'Sulje aiempi tallennus',
      discard: 'Hylkää tallentamattomat muutokset',
      unavailable: 'Tallennus ei ole juuri nyt käytettävissä. Muutoksesi odottavat tässä näkymässä.',
      forbidden: 'Sinulla ei ole oikeutta muokata tätä työraporttia.',
      notFound: 'Työraporttia ei voitu avata tässä työtilassa.',
      failed: 'Muutoksia ei saatu tallennettua. Ne ovat edelleen tässä näkymässä.',
      storageFull: 'Muutoksia ei saatu tallennettua. Tarkista laitteen vapaa tila.',
      tooLarge: 'Työraportti on liian suuri tallennettavaksi. Lyhennä tekstejä tai vähennä rivejä.',
      siteRequired: 'Anna kohteen nimi tai osoite.',
      errors: {
        required: 'Anna arvo.',
        text: 'Tarkista tekstin pituus ja merkit.',
        hundredths: 'Anna sallittu määrä enintään kahdella desimaalilla.',
        date: 'Anna kelvollinen työpäivä.',
        unit: 'Anna yksikkö, jossa on 1–8 kirjainta, numeroa, pistettä tai yhdysmerkkiä.',
        server: 'Tarkista kentän arvo.',
      },
    },
  },
  workspaces: {
    active: 'Aktiivinen yritys',
    addWorkspace: 'Lisää yritys Ekyyn',
    back: 'Takaisin',
    browserSubtitle: 'Paikallinen',
    busySubtitle: 'Toiminto käynnissä…',
    chooseBackup: 'Valitse varmuuskopio',
    close: 'Sulje yritysvalikko',
    confirmSwitch: 'Vaihda yritys',
    continueToBackup: 'Jatka tiedoston valintaan',
    create: 'Luo yritys',
    deleteHeading: 'Yrityksen lopullinen poisto',
    deleteWorkspace: 'Poista yritys',
    deleteFailedNoChange: 'Poistoa ei aloitettu. Yrityksen tiedot eivät muuttuneet.',
    deleteRestartRequired: 'Sulje Eky ja käynnistä se uudelleen ennen yritysten hallinnan jatkamista.',
    deleteOutcomeUnknown: 'Poiston lopputulosta ei voitu vahvistaa. Älä aloita uutta poistoa. Sulje Eky ja käynnistä se uudelleen.',
    deleteReturnPending: 'Palataan aiempaan yritykseen...',
    deleteCompletedSelector: 'Yritys poistettiin. Avataan yritysvalintaa...',
    deleteCompletedReturn: 'Yritys poistettiin. Palataan aiempaan yritykseen...',
    deleteCompletedClose: 'Yritys poistettiin. Voit sulkea Ekyn.',
    recoveryManagementHeading: 'Yrityksen palautushallinta',
    recoveryManagementPending: 'Yrityksen palautuminen on kesken.',
    deleteBackupChoice: 'Varmuuskopio ennen poistoa',
    deleteCreateBackup: 'Luo ja tarkista varmuuskopio ennen poistoa',
    deleteWithoutBackup: 'Jatkan ilman varmuuskopiota ja hyväksyn tietojen menetyksen',
    deleteBackupUnavailable: 'Varmuuskopion voi luoda vain avoimesta kohdeyrityksestä.',
    deleteRemovedData:
      'Yrityksen tietokanta, laskut ja PDF:t, tapahtumahistoria, tallennettu sähköpostisalasana ja yrityksen omat palautuspisteet poistetaan.',
    deleteRetainedData:
      'Muiden yritysten tiedot, itse tallennetut varmuuskopiot, ulkoiset PDF-kopiot ja tekniset virhelokit säilyvät.',
    deleteTypedLabel: 'Vahvista yrityksen nimi',
    deleteTypedLabelHelp: 'Kirjoita yllä oleva nimi täsmälleen samalla kirjainkoolla ja välilyönneillä.',
    deleteContinue: 'Jatka poistovahvistukseen',
    deleteProcessing: 'Odotetaan poistopyynnön tulosta...',
    duplicateWorkspaceNames:
      'Yrityslistassa on samannimisiä yrityksiä. Tiedot säilyvät erillään. Voit nimetä yrityksen uudelleen.',
    fallbackName: 'Eky',
    heading: 'Yritykset',
    importBackup: 'Tuo yritys varmuuskopiosta',
    importHelp:
      'Valitse seuraavaksi .ekybackup-tiedosto. Varmuuskopio tuodaan uutena yrityksenä.',
    kicker: 'Paikalliset yritykset',
    loading: 'Ladataan yrityksiä...',
    loadingWorkspace: 'Ladataan yritystä…',
    localSubtitle: 'Eky · Paikallinen',
    noWorkspaces: 'Ekyssä ei ole vielä paikallisia yrityksiä.',
    openWorkspace: 'Avaa yritys',
    processing: 'Toimintoa valmistellaan turvallisesti...',
    ready: 'Valmis avattavaksi',
    recoveryRequired:
      'Yritysten hallinta odottaa palautuksen tarkistusta. Viimeistele palautus ennen muutoksia.',
    recoverySubtitle: 'Työtila vaatii huoltoa',
    relaunching: 'Eky vaihtaa yrityksen ja käynnistyy uudelleen.',
    rename: 'Nimeä uudelleen',
    replaceActiveButton: 'Korvaa tiedot varmuuskopiosta',
    replaceActiveDescription:
      'Korvaa aktiivisen yrityksen nykyiset tiedot saman yrityksen aiemmasta Eky-varmuuskopiosta.',
    replaceActiveHeading: 'Aktiivisen yrityksen palautus',
    replaceConfirmation: (workspaceLabel: string) =>
      `Olet korvaamassa aktiivisen yrityksen ${workspaceLabel} nykyiset tiedot.`,
    replaceRecoveryPoint:
      'Nykyisistä tiedoista luodaan ensin palautuspiste.',
    replaceRestart: 'Eky käynnistyy uudelleen, jos korvaus onnistuu.',
    replaceSameCompany:
      'Varmuuskopion pitää kuulua täsmälleen samalle yritykselle.',
    requiresRecovery: 'Vaatii palautuksen',
    retry: 'Yritä uudelleen',
    safeError: 'Yritysten tietoja ei voitu käsitellä turvallisesti.',
    saveName: 'Tallenna nimi',
    selectorLabel: (workspaceLabel: string) =>
      `Vaihda yritystä. Aktiivinen yritys: ${workspaceLabel}`,
    switchConfirmation: 'Eky vaihtaa yrityksen ja käynnistyy uudelleen.',
    unavailableSubtitle: 'Yritystiedot eivät ole käytettävissä',
    workspaceName: 'Yrityksen nimi',
    workspaceNameRequired: 'Anna yritykselle nimi.',
    workspaceNameExists: 'Tällä nimellä on jo yritys EKYssä. Valitse toinen nimi.',
    workspaceIdentifier: (workspaceId: string) => `Työtilan tunniste: ${workspaceId}`,
  },
  activity: {
    changeCategories: {
      address: 'osoitetietoja',
      banking: 'pankkitietoja',
      billing: 'laskutustietoja',
      contact: 'yhteystietoja',
      emailConfiguration: 'sähköpostiasetuksia',
      identity: 'perustietoja',
      invoicingDefaults: 'laskutusasetuksia',
      pricing: 'hinnoittelua',
      status: 'tilaa',
    },
    companySettingsChangeSummary: (categories: readonly string[]) =>
      `Oman yrityksen ${formatFinnishList(categories)} päivitetty`,
    categories: {
      all: 'Kaikki',
      companySettings: 'Oma yritys',
      customers: 'Asiakkaat',
      invoicing: 'Laskutus',
    },
    category: 'Kategoria',
    customerNumber: 'Asiakas',
    customerChangeSummary: (
      customerNumber: string | null,
      categories: readonly string[],
    ) =>
      customerNumber === null
        ? `Asiakkaan ${formatFinnishList(categories)} päivitetty`
        : `Asiakkaan ${customerNumber} ${formatFinnishList(categories)} päivitetty`,
    empty: 'Tapahtumia ei ole vielä.',
    event: 'Tapahtuma',
    filters: 'Tapahtumien suodatus',
    heading: 'Tapahtumat',
    invoiceNumber: 'Lasku',
    kicker: 'Historia',
    loadError: 'Tapahtumia ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    loading: 'Ladataan tapahtumia...',
    noReference: 'Oma yritys',
    nextPage: 'Seuraava',
    occurredAt: 'Ajankohta',
    outcome: 'Tila',
    outcomes: {
      all: 'Kaikki',
      blocked: 'Estetty',
      failure: 'Epäonnistui',
      success: 'Onnistui',
      unknown: 'Epäselvä',
    },
    month: 'Kuukausi',
    multipleDataGroupsUpdated: 'Useita tietoryhmiä päivitettiin',
    page: 'Sivu {page}',
    pageSize: 'Rivejä',
    pagination: 'Tapahtumasivut',
    previousPage: 'Edellinen',
    reference: 'Kohde',
    types: {
      'companyEmailSecret.configured': 'Sähköpostisalasana asetettu',
      'companyEmailSecret.removed': 'Sähköpostisalasana poistettu',
      'companySettings.updated': 'Oman yrityksen tietoja päivitetty',
      'customer.activated': 'Asiakas aktivoitu',
      'customer.created': 'Asiakas luotu',
      'customer.deactivated': 'Asiakas passivoitu',
      'customer.updated': 'Asiakasta päivitetty',
      'invoice.approved': 'Lasku hyväksytty',
      'invoice.cancelled': 'Lasku peruttu',
      'invoice.listHidden': 'Lasku poistettu listalta',
      'invoice.listRestored': 'Lasku palautettu listalle',
      'invoice.creditApproved': 'Hyvityslasku hyväksytty',
      'invoice.creditDraftCreated': 'Hyvitysluonnos luotu',
      'invoice.creditReapproved': 'Hyvityslasku hyväksytty uudelleen',
      'invoice.delivered': 'Lasku toimitettu',
      'invoice.deliveryFailed': 'Laskun lähetys epäonnistui',
      'invoice.deliveryOutcomeUnknown':
        'Laskun toimitustulos jäi epäselväksi',
      'invoice.deliveryPending': 'Laskun toimitus odottaa selvitystä',
      'invoice.paymentMarkReverted': 'Laskun maksumerkintä poistettu',
      'invoice.paymentMarkedPaid': 'Lasku merkitty maksetuksi',
      'invoiceNumberingSettings.updated': 'Laskunumerointia päivitetty',
      'invoiceNumberingSeries.activated':
        'Uusi laskunumerosarja otettu käyttöön',
      'invoicePaymentSettings.updated': 'Laskutuksen maksuehtoja päivitetty',
      'invoice.reapproved': 'Lasku hyväksytty uudelleen',
      'invoice.reopenedForEdit': 'Lasku palautettu muokattavaksi',
      'invoiceVatRates.updated': 'Laskutuksen ALV-kantoja päivitetty',
    },
  },
  diagnostics: {
    browseLimited: 'Tapahtumahaun työraja täyttyi. Näkyvät tapahtumat säilyivät.',
    browseStale: 'Selaus on vanhentunut. Aloita uusi haku Uusimmat-valinnalla.',
    browseNewest: 'Uusimmat',
    browseOlder: 'Vanhemmat',
    browseNewer: 'Uudemmat',
    browseRetry: 'Yritä uudelleen',
    browseLabel: 'Diagnostiikkatapahtumien selaus',
    browseCount: (count: number) => `${count} tapahtumaa`,
    browseEmptyPage: 'Tässä erässä ei ole näytettäviä tapahtumia.',
    appVersion: 'Sovellusversio',
    buildCreatedAt: 'Koontiaika',
    buildRevision: 'Build revision',
    buildState: 'Buildin tila',
    category: 'Luokka',
    cipherName: 'TLS-salausmenetelmä',
    cleanBuild: 'Puhdas',
    component: 'Osa',
    completionErrorCode: 'Lisävirhe',
    correlationId: 'Korrelaatiotunniste',
    components: {
      backend: 'Paikallinen palvelu',
      desktop: 'Työpöytäsovellus',
    },
    description:
      'Tekninen näkymä näyttää vain rajatut ja turvalliset tapahtumatiedot.',
    createSupportBundle: 'Luo tukipaketti',
    createSupportBundleError:
      'Tukipakettia ei voitu luoda turvallisesti.',
    creatingSupportBundle: 'Luodaan tukipakettia...',
    database: 'Tietokanta',
    databaseHealth: {
      failed: 'Tarkistus epäonnistui',
      ok: 'Kunnossa',
      unavailable: 'Ei käytettävissä',
    },
    databaseSummary: (
      migrationCount: number,
      latestMigrationName: string | null,
    ) =>
      latestMigrationName === null
        ? `${migrationCount} migraatiota`
        : `${migrationCount} migraatiota, viimeisin ${latestMigrationName}`,
    dirtyBuild: 'Työpuussa oli muutoksia',
    details: 'Tiedot',
    duration: 'Kesto',
    durationValue: (durationMs: number) => `${durationMs} ms`,
    electronVersion: 'Electron',
    empty: 'Diagnostiikkatapahtumia ei ole vielä.',
    eventRead: {
      partial: 'Diagnostiikkatiedot ovat osittaiset. Näkyvissä on vain luettu aineisto.',
      unavailable: 'Diagnostiikkatietoja ei voitu lukea.',
      notConfigured: 'Tässä ajotilassa ei ole määritetty diagnostiikan lokilähdettä.',
    },
    summaryRead: {
      partial: 'Lokiyhteenveto on osittainen. Ajat ja määrät koskevat havaittua aineistoa.',
      unavailable: 'Teknisten lokien yhteenvetoa ei voitu lukea.',
      notConfigured: 'Tässä ajotilassa ei ole määritetty teknisten lokien lähdettä.',
    },
    errorCode: 'Virhekoodi',
    event: 'Tapahtuma',
    fingerprint: 'Virheen sormenjälki',
    heading: 'Diagnostiikka',
    kicker: 'Tekninen tila',
    loadError:
      'Diagnostiikkaa ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    loading: 'Ladataan diagnostiikkaa...',
    latestError: 'Viimeisin virhe',
    latestSecurityEvent: 'Viimeisin turvallisuustapahtuma',
    latestWarning: 'Viimeisin varoitus',
    logPeriod: 'Lokien aikaväli',
    logSize: 'Lokien koko',
    noData: 'Ei tietoja',
    noCompletionError: 'Ei lisävirhettä',
    noErrorCode: 'Ei virhekoodia',
    nodeVersion: 'Node.js',
    no: 'Ei',
    occurredAt: 'Ajankohta',
    operationId: 'Operaatiotunniste',
    primaryReasonCode: 'Ensisyy',
    openLogFolder: 'Avaa lokikansio',
    openLogFolderError: 'Lokikansiota ei voitu avata turvallisesti.',
    operationalLogs: 'Tekniset tiedostolokit',
    peerCertificateFingerprint:
      'Palvelinsertifikaatin SHA-256-sormenjälki',
    outcomes: {
      blocked: 'Estetty',
      failure: 'Epäonnistui',
      success: 'Onnistui',
      unknown: 'Epäselvä',
    },
    runtime: 'Ajonaikainen ympäristö',
    runtimeInstance: 'Käynnistyskerta',
    retryable: 'Voidaanko yrittää uudelleen',
    showDetails: 'Näytä tiedot',
    sideEffectState: 'Sivuvaikutusten tila',
    sideEffectStates: {
      committed: 'Tallentui',
      none: 'Ei sivuvaikutuksia',
      rolledBack: 'Peruttiin',
      unknown: 'Epäselvä',
    },
    smtpProfile: 'SMTP-profiili',
    tlsVersion: 'TLS-versio',
    stage: 'Vaihe',
    status: 'Tila',
    summaryHeading: 'Järjestelmäyhteenveto',
    summaryLoading: 'Ladataan järjestelmäyhteenvetoa...',
    supportBundleCreated:
      'Eky-tukipaketti luotiin GZip-pakattuna JSON-tiedostona. Paketti ei ole salattu. Lähetä se vain luotetulle tukihenkilölle.',
    version: 'Versio',
    yes: 'Kyllä',
  },
  customers: {
    activityDescriptions: {
      activated: 'Asiakas aktivoitiin',
      categories: (categories: readonly string[]) =>
        `Päivitettiin ${formatFinnishList(categories)}`,
      created: 'Asiakas luotiin',
      deactivated: 'Asiakas passivoitiin',
      updated: 'Asiakkaan tietoja päivitettiin',
    },
    activityEmpty: 'Asiakkaan tapahtumia ei ole vielä.',
    activityLoadError:
      'Asiakkaan tapahtumahistoriaa ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    activityLoading: 'Ladataan asiakkaan tapahtumia...',
    activityPagination: 'Asiakkaan tapahtumasivut',
    add: 'Lisää',
    addCustomer: 'Lisää asiakas',
    additionalInformation: 'Lisätiedot',
    address: 'Osoite',
    active: 'Aktiivinen',
    activeFirst: 'Aktiiviset ensin',
    activeFirstShort: 'A ensin',
    actions: 'Toiminnot',
    allCustomers: 'Kaikki',
    automaticCustomerNumber: 'Luo automaattisesti',
    backToCustomerList: 'Takaisin asiakaslistaan',
    backToCustomerOverview: 'Takaisin asiakaskortille',
    basicInformation: 'Perustiedot',
    businessId: 'Y-tunnus',
    billingRecipientInvoiceEmpty:
      'Isännöitsijätoimistolla ei ole taloyhtiöiden laskuja vastaanottajana.',
    billingRecipientInvoiceListControls:
      'Vastaanottajana saatujen taloyhtiölaskujen asetukset',
    billingRecipientInvoiceLoadError:
      'Vastaanottajana saatuja taloyhtiölaskuja ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    billingRecipientInvoiceLoading:
      'Ladataan vastaanottajana saatuja taloyhtiölaskuja...',
    billingRecipientInvoices: 'Taloyhtiöiden laskut vastaanottajana',
    cancel: 'Peruuta',
    created: 'Luotu',
    createInvoice: 'Luo lasku',
    city: 'Kaupunki',
    close: 'Sulje',
    comment: 'Kommentti',
    contact: 'Yhteystieto',
    contactInformation: 'Yhteystiedot',
    collapseManagedHousingCompanies: 'Sulje taloyhtiöt',
    customer: 'Asiakas',
    customerActivity: 'Asiakkaan tapahtumat',
    customerCard: 'Asiakaskortti',
    customerCardNavigation: 'Asiakaskortin navigointi',
    customerInvoices: 'Asiakkaan laskut',
    customerListNavigation: '← Asiakaslistaan',
    customerList: 'Asiakaslista',
    customerModule: 'Asiakasmoduuli',
    customerNumber: 'Asiakasnumero',
    customerNumberHelp:
      'Automaattinen numero muodostetaan backendissä. Voit myös syöttää oman numeron, jos se on vapaa.',
    customerRegister: 'Asiakaskortisto',
    customers: 'Asiakkaat',
    customerType: 'Asiakastyyppi',
    customerTypeFilter: 'Asiakastyypin valinta',
    companyDefaultPricing: 'Oman yrityksen oletustuntihinta',
    defaultHourlyRateLoadError:
      'Oman yrityksen oletustuntihintaa ei voitu ladata.',
    defaultHourlyRateLoading: 'Ladataan oletustuntihintaa...',
    defaultHourlyRateNotConfigured:
      'Oman yrityksen oletustuntihintaa ei ole asetettu',
    customerSpecificPricing: 'Asiakaskohtainen tuntihinta',
    email: 'Sähköposti',
    edit: 'Muokkaa',
    editCustomer: 'Muokkaa asiakasta',
    empty: 'Asiakkaita ei ole vielä.',
    emptyForSearch: 'Haulla ei löytynyt asiakkaita.',
    emptyForSelectedType: 'Valitussa asiakastyypissä ei ole asiakkaita.',
    expandManagedHousingCompanies: 'Avaa taloyhtiöt',
    fallbackError: 'Jotain meni vikaan.',
    formDescription:
      'Täytä ensin perustiedot. Yhteystiedot, osoite ja kommentti täydentävät asiakaskorttia myöhempää käyttöä varten.',
    housingCompany: 'Taloyhtiö',
    history: 'Historia',
    hourlyRateOverride: 'Asiakaskohtainen tuntihinta €/h',
    hourlyRate: 'Tuntihinta',
    hourlyRateOverrideHelp:
      'Jos kenttä jätetään tyhjäksi, käytetään oman yrityksen oletustuntihintaa.',
    inactive: 'Passivoitu',
    inactiveFirst: 'Passivoidut ensin',
    inactiveFirstShort: 'P ensin',
    invalidHourlyRate: 'Tuntihinnan pitää olla euroina, esimerkiksi 65 tai 65,50.',
    invoice: 'Lasku',
    invoiceCategories: {
      approved: 'Hyväksytyt ja toimitusta odottavat',
      cancelled: 'Perutut',
      credited: 'Hyvitetyt ja osittain hyvitetyt',
      drafts: 'Luonnokset',
      paid: 'Maksetut',
      sent: 'Lähetetyt',
    },
    invoiceDate: 'Päiväys',
    invoiceDraft: 'Luonnos',
    invoiceEmpty: 'Asiakkaalla ei ole vielä laskuja tai luonnoksia.',
    invoiceLoadError:
      'Asiakkaan laskuja ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    invoiceLoading: 'Ladataan asiakkaan laskuja...',
    invoiceListControls: 'Asiakkaan laskulistan asetukset',
    invoicePageSize: 'Rivejä osiossa',
    invoicePagination: 'laskusivut',
    invoiceStatuses: {
      approved: 'Hyväksytty',
      cancelled: 'Peruttu',
      creditInvoice: 'Hyvityslasku',
      draft: 'Luonnos',
      fullyCredited: 'Kokonaan hyvitetty',
      partiallyCredited: 'Osittain hyvitetty',
      paid: 'Maksettu',
      sent: 'Lähetetty',
    },
    invoicing: 'Laskutus',
    loading: 'Ladataan asiakkaita...',
    manualCustomerNumber: 'Syötä itse',
    managedByPropertyManager: 'Isännöitsijätoimisto',
    managedHousingCompaniesHeading: 'Hallinnoidut taloyhtiöt',
    managedHousingCompanies: 'hallinnoitua taloyhtiötä',
    name: 'Nimi',
    newCustomer: 'Uusi asiakas',
    newCustomerAction: 'Uusi asiakas',
    nextPage: 'Seuraava',
    noValue: 'Ei asetettu',
    noPropertyManager: 'Ei valittu',
    noManagedHousingCompanies: 'Ei taloyhtiöitä',
    oneManagedHousingCompany: '1 hallinnoitu taloyhtiö',
    openInvoice: 'Avaa lasku',
    openInvoiceWithNumber: (invoiceNumber: string) =>
      `Avaa lasku ${invoiceNumber}`,
    openCustomerCard: 'Avaa',
    openCustomerCardWithName: (customerName: string) =>
      `Avaa asiakaskortti ${customerName}`,
    openInInvoicing: 'Avaa laskutuksessa',
    organization: 'Yritys',
    other: 'Muu',
    phone: 'Puhelin',
    placeholderBusinessId: '1234567-8',
    placeholderCity: 'Kaupunki',
    placeholderComment: 'Sisäinen kommentti',
    placeholderCustomerNumber: '1001',
    placeholderEmail: 'asiakas@example.fi',
    placeholderHourlyRateOverride: '65,00',
    placeholderName: 'Esimerkki Asiakas Oy',
    placeholderPhone: '040 123 4567',
    placeholderPostalCode: '00100',
    placeholderStreetAddress: 'Katuosoite 1',
    postalCode: 'Postinumero',
    pricing: 'Hinnoittelu',
    pricingSource: 'Hinnan lähde',
    previousPage: 'Edellinen',
    privatePerson: 'Yksityishenkilö',
    propertyManager: 'Isännöitsijätoimisto',
    propertyManagerHelp:
      'Valitse isännöitsijätoimisto, jonka alle taloyhtiö kuuluu.',
    searchCustomer: 'Hae asiakasta',
    searchCustomerPlaceholder: 'Hae asiakasta...',
    saveChanges: 'Tallenna muutokset',
    saving: 'Tallennetaan',
    sortAscending: 'A-Ö',
    sortByCity: 'Paikkakunta',
    sortByColumn: 'Lajittele sarake',
    sortByCustomerNumber: 'Asiakasnumero',
    sortByCustomerType: 'Asiakastyyppi',
    sortByName: 'Nimi',
    sortByStatus: 'Tila',
    sortCustomers: 'Lajittelu',
    sortDescending: 'Ö-A',
    status: 'Tila',
    streetAddress: 'Katuosoite',
    recordInformation: 'Tietueen tiedot',
    creditDraft: 'Hyvitysluonnos',
    creditInvoice: 'Hyvityslasku',
    creditInvoiceRelation: (invoiceNumbers: readonly string[]) =>
      `Hyvityslaskut: ${invoiceNumbers.join(', ')}`,
    creditRelation: 'Hyvityssuhde',
    creditsInvoice: (invoiceNumber: string) =>
      `Hyvittää laskua ${invoiceNumber}`,
    currentPage: (page: number) => `Sivu ${page}`,
    dueDate: 'Eräpäivä',
    page: (page: number, totalPages: number) =>
      `Sivu ${page} / ${totalPages}`,
    total: 'Yhteensä',
    updated: 'Päivitetty',
    customerLoadError:
      'Asiakaskorttia ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    customerLoading: 'Ladataan asiakaskorttia...',
    customerNotFound: 'Asiakaskorttia ei löytynyt.',
  },
  companySettings: {
    workReportOwnerTitle: 'Työraporttien yrityspari',
    workReportOwnerOpen: 'Avaa yritysparin vahvistus',
    workReportOwnerPending: 'Odotetaan omistajan vahvistusta…',
    workReportOwnerResult: {
      confirmed: 'Yrityspari vahvistettiin.',
      confirmedWithFetch: 'Yrityspari vahvistettiin ja raporttien haku sallittiin tähän työtilaan.',
      bindingConfirmedFetchUnavailable: 'Yrityspari vahvistettiin. Raporttien hakulupaa ei voitu tallentaa.',
      cancelled: 'Yritysparin vahvistus peruttiin.',
      unavailable: 'Yritysparin vahvistus ei ole käytettävissä tässä työtilassa.',
    },
    workReportOAuthTitle: 'Työraporttien Google-kirjautuminen',
    workReportOAuthChoose: 'Valitse Desktop OAuth -asiakkaan JSON-tiedosto',
    workReportOAuthPending: 'Odotetaan tiedostovalintaa…',
    workReportOAuthResult: {
      configured: 'Google-kirjautumisen asiakastiedosto on otettu käyttöön.',
      alreadyConfigured: 'Google-kirjautumisen asiakastiedosto on jo käytössä.',
      cancelled: 'Tiedoston valinta peruttiin.',
      setupUnavailable: 'Google-kirjautumisen asiakastiedoston käyttöönotto ei onnistunut.',
    },
    reload: 'Lataa tiedot uudelleen',
    address: 'Osoite',
    bankDetails: 'Pankkitiedot',
    bankDetailsHelp:
      'Näitä tietoja käytetään myöhemmin laskun maksutiedoissa, PDF:ssä ja sähköpostilähetyksessä.',
    bankName: 'Pankin nimi',
    basicInformation: 'Perustiedot',
    bic: 'BIC',
    businessId: 'Y-tunnus',
    city: 'Kaupunki',
    companyName: 'Yrityksen nimi',
    companyAndContactInformation: 'Perustiedot ja yhteystiedot',
    contactInformation: 'Yhteystiedot',
    billingPrices: 'Laskutushinnat',
    defaultHourlyRate: 'Oletustuntihinta €/h',
    defaultHourlyRateHelp:
      'Jos asiakkaalle ei ole asetettu omaa tuntihintaa, laskutuksen pikavalinta käyttää tätä hintaa.',
    email: 'Sähköposti',
    emailDeliveryProvider: 'Sähköpostin lähetystapa',
    emailDeliverySettings: 'Sähköpostiasetukset',
    emailDeliverySettingsHelp:
      'Näillä asetuksilla valmistellaan laskun sähköpostilähetystä. SMTP-salasana hallitaan erikseen turvallisessa työpöytäsovelluksessa.',
    emailProviderDryRun: 'Kuivaharjoittelu',
    emailProviderDnaSmtp: 'DNA SMTP',
    emailDnaSmtpProfileHelp:
      'DNA SMTP käyttää aina suojattua yhteyttä: smtp.dnamail.fi, portti 465 ja implicit TLS (vähintään TLS 1.2). Näitä yhteysasetuksia ei voi muuttaa.',
    emailSenderAddress: 'Lähettäjän sähköpostiosoite',
    emailSenderName: 'Lähettäjän nimi',
    emailSecretChange: 'Vaihda salasana',
    emailSecretConfigured: 'Salasana asetettu',
    emailSecretDescription:
      'Salasana suojataan käyttöjärjestelmän salauksella. Sitä ei tallenneta yritystietoihin eikä näytetä tallennuksen jälkeen.',
    emailSecretDesktopOnly:
      'Salasanan hallinta on käytettävissä vain turvallisessa Eky-työpöytäsovelluksessa.',
    emailSecretHeading: 'SMTP-salasana',
    emailSecretHelp:
      'Anna postilaatikon salasana. Salasanaa ei esitäytetä, palauteta selaimelle eikä tallenneta lomakkeeseen.',
    emailSecretKicker: 'Sähköpostin suojaus',
    emailSecretLoadError:
      'SMTP-salasanan tilaa ei voitu tarkistaa. Yritä hetken kuluttua uudelleen.',
    emailSecretLoading: 'Tarkistetaan SMTP-salasanan tilaa...',
    emailSecretNewPassword: 'Uusi SMTP-salasana',
    emailSecretNotConfigured: 'Salasanaa ei ole asetettu',
    emailSecretStatusUnknown: 'Salasanan tila on tuntematon',
    emailSecretOutcomeUnknown:
      'Salasanamuutoksen lopputulosta ei voitu varmistaa. Älä toista muutosta tässä ajossa. Sulje Eky ja avaa se uudelleen ennen salasanan tarkistamista tai uudelleensyöttöä.',
    emailSecretAuditIncomplete:
      'Salasanamuutoksen tapahtumamerkintää ei voitu viimeistellä. Muutos on voinut tallentua. Sulje Eky ja avaa se uudelleen ennen jatkamista.',
    emailSecretPassword: 'SMTP-salasana',
    emailSecretRemove: 'Poista salasana',
    emailSecretRemoveConfirm:
      'Haluatko varmasti poistaa tallennetun SMTP-salasanan?',
    emailSecretRemoveError:
      'SMTP-salasanaa ei voitu poistaa turvallisesti. Yritä hetken kuluttua uudelleen.',
    emailSecretRemoveSuccess: 'SMTP-salasana poistettu.',
    emailSecretSaveError:
      'SMTP-salasanaa ei voitu tallentaa turvallisesti. Tarkista tieto ja yritä uudelleen.',
    emailSecretSaveSuccess: 'SMTP-salasana tallennettu turvallisesti.',
    emailSecretSaving: 'Tallennetaan...',
    emailSecretWorking: 'Käsitellään SMTP-salasanaa...',
    emailSecretSet: 'Aseta salasana',
    emailSecretStatus: 'Salasanan tila',
    emailSmtpHost: 'SMTP-palvelin',
    emailSmtpPort: 'SMTP-portti',
    emailSmtpSecurity: 'Yhteyden suojaus',
    emailSmtpStartTls: 'STARTTLS',
    emailSmtpTls: 'TLS',
    emailTestRecipientOverride: 'SMTP-testin vastaanottaja',
    emailTestRecipientOverrideHelp:
      'Käytetään vain Testitoiminnot-osion hallituissa SMTP-testiviesteissä. Oikea lasku lähetetään laskulla vahvistettuun osoitteeseen.',
    emailUsername: 'SMTP-käyttäjätunnus',
    fallbackError: 'Jotain meni vikaan.',
    formDescription:
      'Hallinnoi yrityksen perustietoja sekä laskutus-, maksu- ja sähköpostiasetuksia.',
    formHeading: 'Oman yrityksen tiedot',
    formKicker: 'Asetukset',
    hourlyRateShortcut: 'Tuntityön pikavalinta',
    hourlyRateShortcutHelp:
      'Kun kirjoitat tämän sanan laskurivin nimikkeeksi, tuntihinta ehdotetaan kerran automaattisesti. Tyhjä kenttä poistaa pikavalinnan käytöstä.',
    invoiceNumberingDefaultInfo:
      'Näytetään oletusasetukset. Tallenna asetukset, jos haluat ottaa ne käyttöön ennen ensimmäisen laskun hyväksyntää.',
    invoicePdfArchiveChangeDirectory: 'Vaihda kansio',
    invoicePdfArchiveChooseDirectory: 'Valitse kansio',
    invoicePdfArchiveConflict:
      'Samanniminen mutta eri sisältöinen PDF on jo kansiossa. Eky ei ylikirjoita tiedostoa. Tarkista kansio ja yritä uudelleen.',
    invoicePdfArchiveDescription:
      'Eky voi tallentaa onnistuneesti toimitetusta laskusta ylimääräisen PDF-kopion valitsemaasi paikalliseen kansioon. Toiminto ei korvaa varmuuskopiointia.',
    invoicePdfArchiveDesktopOnly:
      'Paikallinen PDF-kopiointi on käytettävissä vain Eky-työpöytäsovelluksessa.',
    invoicePdfArchiveDirectory: 'Valittu kansio',
    invoicePdfArchiveDisable: 'Poista käytöstä',
    invoicePdfArchiveDisabled: 'Ei käytössä',
    invoicePdfArchiveEnabled: 'Käytössä',
    invoicePdfArchiveHeading: 'Toimitettujen laskujen PDF-kopiot',
    invoicePdfArchiveKicker: 'Paikallinen arkisto',
    invoicePdfArchiveLastSaved: 'Viimeisin onnistunut kopio',
    invoicePdfArchiveLoadError:
      'PDF-kopioinnin tilaa ei voitu tarkistaa turvallisesti.',
    invoicePdfArchiveLoading: 'Tarkistetaan PDF-kopioinnin tilaa...',
    invoicePdfArchiveWorking: 'Käsitellään PDF-arkistoa...',
    invoicePdfArchiveOpenDirectory: 'Avaa kansio',
    invoicePdfArchiveOperationError:
      'PDF-kopiointia ei voitu käsitellä turvallisesti. Yritä uudelleen.',
    invoicePdfArchivePending: 'Odottavia kopioita',
    invoicePdfArchivePendingError:
      'Kaikkia PDF-kopioita ei voitu tallentaa. Tarkista valitun kansion saatavuus ja yritä uudelleen.',
    invoicePdfArchiveRetry: 'Yritä odottavia uudelleen',
    invoicePdfArchiveStatus: 'Tila',
    profileBackupAppVersion: 'Eky-versio',
    profileBackupArchiveExcluded:
      'Toimitettujen laskujen valinnainen PDF-arkistokansio ei kuulu varmuuskopioon.',
    profileBackupBusinessDataSize: 'Tietojen koko',
    profileBackupCreate: 'Luo varmuuskopio',
    profileBackupCreatedAt: 'Luotu',
    profileBackupCreateSuccess:
      'Salattu varmuuskopio luotiin ja tarkistettiin onnistuneesti.',
    profileBackupDescription:
      'Suojaa paikallisen yritystyötilan tietokannan ja Ekyssä säilytettävät laskuasiakirjat salattuun varmuuskopioon.',
    profileBackupDesktopOnly:
      'Varmuuskopiointi ja palautus ovat käytettävissä vain Eky-työpöytäsovelluksessa.',
    profileBackupDocumentCount: 'Laskuasiakirjoja',
    profileBackupHeading: 'Varmuuskopiointi ja palautus',
    profileBackupInspect: 'Tarkista varmuuskopio',
    profileBackupInspectionHeading: 'Tarkistettu varmuuskopio',
    profileBackupInspectSuccess:
      'Varmuuskopion salasana, eheys ja sisältö tarkistettiin onnistuneesti.',
    profileBackupKicker: 'Tietojen suojaus',
    profileBackupLatestSuccessful: 'Viimeisin siirrettävä varmuuskopio:',
    profileBackupLoadError:
      'Varmuuskopioinnin tilaa ei voitu tarkistaa turvallisesti.',
    profileBackupLoading: 'Tarkistetaan varmuuskopioinnin tilaa...',
    profileBackupCreating: 'Luodaan varmuuskopiota...',
    profileBackupInspecting: 'Valitaan ja tarkistetaan varmuuskopiota...',
    profileRecoveryPointCreating: 'Luodaan palautuspistettä...',
    profileBackupOperationError:
      'Toimintoa ei voitu suorittaa turvallisesti. Nykyisiä yritystietoja ei korvattu.',
    profileBackupPasswordWarning:
      'Varmuuskopion unohtunutta salasanaa ei voida palauttaa.',
    profileBackupPortableDescription:
      'Siirrettävä varmuuskopio suojataan itse valitsemallasi salasanalla.',
    profileBackupPortableHeading: 'Siirrettävä salattu varmuuskopio',
    profileBackupProfileDifferent: 'Toinen tai tyhjä yritystyötila',
    profileBackupProfileMatch: 'Työtilan vastaavuus',
    profileBackupProfileSame: 'Nykyinen yritystyötila',
    profileBackupWorkspaceRestoreInfo:
      'Varmuuskopion palautus kuuluu Yritykset-valikkoon: eri yritys tuodaan uutena ja vain saman yrityksen tiedot voidaan korvata.',
    profileBackupSecretExcluded:
      'SMTP-salasanaa tai muita käyttöjärjestelmän salaisuuksia ei sisällytetä varmuuskopioon.',
    profileRecoveryPointCreate: 'Luo palautuspiste nyt',
    profileRecoveryPointCreateSuccess:
      'Konekohtainen palautuspiste luotiin ja tarkistettiin.',
    profileRecoveryPointsAvailable: 'Käytettävissä',
    profileRecoveryPointsBudgetWarning:
      'Suojatut palautuspisteet käyttävät tavallista enemmän levytilaa. Eky säilyttää ne turvallisuussyistä.',
    profileRecoveryPointsCount: 'Palautuspisteitä',
    profileRecoveryPointsHeading: 'Automaattiset palautuspisteet',
    profileRecoveryPointsLatest: 'Viimeisin tarkistettu',
    profileRecoveryPointsNextCheck: 'Seuraava automaattinen tarkistus',
    profileRecoveryPointsNone: 'Ei vielä palautuspistettä',
    profileRecoveryPointsNotScheduled: 'Ei ajastettua tarkistusta',
    profileRecoveryPointsEncryptionUnavailable:
      'Käyttöjärjestelmän turvallinen salaus ei ole saatavilla. Palautuspisteitä ei luoda salaamattomana.',
    profileRecoveryPointsStatus: 'Tila',
    profileRecoveryPointsUnavailable: 'Ei käytettävissä',
    invoiceListHeading: 'Laskulistat',
    showHiddenSentInvoices: 'Näytä poistetut lähetetyt laskut',
    invoiceListDescription:
      'Valinta tallentuu heti tälle yritykselle. Laskutus-näkymän loppuun tulee erillinen lista, josta voit palauttaa laskut tavallisille listoille.',
    invoiceListLoading: 'Ladataan laskulistan asetusta...',
    invoiceListLoadError: 'Poistettujen laskujen näyttöasetusta ei voitu ladata.',
    invoiceListSaveError:
      'Asetuksen tallennusta ei voitu varmistaa. Lataa tiedot uudelleen ja tarkista valinta.',
    invoiceListSaved: 'Laskulistan asetus tallennettu.',
    invoiceNumberingDescription:
      'Määritä, miten viralliset laskunumerot muodostetaan hyväksynnässä. Varsinainen laskunumero annetaan vasta, kun lasku hyväksytään.',
    invoiceNumberingFirstSequenceNumber: 'Ensimmäinen numero',
    invoiceNumberingFiscalYearLabel: 'Laskunumeron vuosi',
    invoiceNumberingFiscalYearLabels: {
      start: 'Tilikauden alkamisvuosi',
      end: 'Tilikauden päättymisvuosi',
    },
    invoiceNumberingFiscalYearExample: (period: string, year: number) =>
      `Esimerkiksi tilikausi ${period} → ${year}`,
    invoiceNumberingFiscalYearStartMonth: 'Tilikauden aloituskuukausi',
    invoiceNumberingHasUsedNumbering: 'Numerointia käytetty',
    invoiceNumberingHeading: 'Laskunumerointi',
    invoiceNumberingIsPersisted: 'Asetukset tallennettu',
    invoiceNumberingKicker: 'Laskutusasetukset',
    invoiceNumberingLoading: 'Ladataan laskunumeroinnin asetuksia...',
    invoiceNumberingLoadError:
      'Laskunumeroinnin asetuksia ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    invoiceNumberingLocked: 'Tallennus lukittu',
    invoiceNumberingMode: 'Numerointitapa',
    invoiceNumberingModes: {
      calendarYearSequence: 'Kalenterivuosittainen numerointi',
      fiscalYearSequence: 'Tilikausittainen numerointi',
      plainSequence: 'Jatkuva numerointi',
    },
    invoiceNumberingMonths: {
      april: 'Huhtikuu',
      august: 'Elokuu',
      december: 'Joulukuu',
      february: 'Helmikuu',
      january: 'Tammikuu',
      july: 'Heinäkuu',
      june: 'Kesäkuu',
      march: 'Maaliskuu',
      may: 'Toukokuu',
      november: 'Marraskuu',
      october: 'Lokakuu',
      september: 'Syyskuu',
    },
    invoiceNumberingSave: 'Tallenna numerointiasetukset',
    invoiceNumberingSaveError:
      'Laskunumeroinnin asetuksia ei voitu tallentaa. Tarkista tiedot ja yritä uudelleen.',
    invoiceNumberingSaveSuccess: 'Laskunumeroinnin asetukset tallennettu.',
    invoiceNumberingSequencePadding: 'Numeron vähimmäispituus',
    invoiceNumberingSequencePaddingHelp:
      'Esimerkiksi arvo 3 muodostaa sarjan numerot muodossa 001, 002 ja 003.',
    invoiceNumberingSeriesKey: 'Sarja',
    invoiceNumberingSeriesActivate: 'Ota uusi sarja käyttöön',
    invoiceNumberingSeriesActivating: 'Otetaan käyttöön...',
    invoiceNumberingSeriesActivatedAt: 'Otettu käyttöön',
    invoiceNumberingSeriesActivationError:
      'Uutta laskunumerosarjaa ei voitu ottaa käyttöön. Tarkista tiedot ja yritä uudelleen.',
    invoiceNumberingSeriesActivationSuccess:
      'Uusi laskunumerosarja otettiin käyttöön.',
    invoiceNumberingSeriesActive: 'Nykyinen aktiivinen numerointisarja',
    invoiceNumberingSeriesCancel: 'Peruuta',
    invoiceNumberingSeriesChosenFirstNumber: 'Uuden sarjan ensimmäinen numero',
    invoiceNumberingSeriesConfigureHeading:
      '1. Määritä uusi numerointisarja',
    invoiceNumberingSeriesConfirmationLabel:
      'Kirjoita vahvistusteksti täsmälleen tässä muodossa:',
    invoiceNumberingSeriesConfirmHeading:
      '2. Tarkista ja vahvista muutos',
    invoiceNumberingSeriesConflictError:
      'Numerointitiedot muuttuivat tai aloitusnumero ei ole enää turvallinen. Lataa näkymä uudelleen ja tarkista tiedot.',
    invoiceNumberingSeriesContinue: 'Jatka vahvistukseen',
    invoiceNumberingSeriesCurrent: 'Nykyinen sarja',
    invoiceNumberingSeriesDescription:
      'Käytössä olevaa sarjaa ei muuteta. Tarvittaessa voit ottaa uuden sarjan käyttöön hallitusti; vanhat laskut ja sarjahistoria säilyvät ennallaan.',
    invoiceNumberingSeriesExhausted:
      'Näillä asetuksilla ei voida muodostaa turvallista uutta numerosarjaa.',
    invoiceNumberingSeriesHistory: 'Aiemmat numerointisarjat',
    invoiceNumberingSeriesIrreversibleWarning:
      'Muutos ottaa käyttöön kokonaan uuden laskunumerosarjan. Vanhaa sarjaa ei voi palauttaa aktiiviseksi eikä jo annettuja laskunumeroita muuteta.',
    invoiceNumberingSeriesLoadError:
      'Laskunumerosarjoja ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    invoiceNumberingSeriesLoading: 'Ladataan laskunumerosarjoja...',
    invoiceNumberingSeriesMinimum: 'Pienin turvallinen aloitusnumero:',
    invoiceNumberingSeriesNew: 'Uusi sarja',
    invoiceNumberingSeriesNumberPreview: 'Esimerkkilaskunumero pienimmällä aloitusnumerolla:',
    invoiceNumberingSeriesPreviewAction: 'Laske turvallinen aloitusnumero',
    invoiceNumberingSeriesPreviewDate: 'Esikatselun päivämäärä',
    invoiceNumberingSeriesPreviewError:
      'Turvallista aloitusnumeroa ei voitu tarkistaa. Yritä hetken kuluttua uudelleen.',
    invoiceNumberingSeriesPreviewLoading: 'Tarkistetaan...',
    invoiceNumberingSeriesPreviewWarning:
      'Esikatselu ei varaa numeroa. Backend tarkistaa turvallisen aloituksen uudelleen vasta käyttöönoton transaktiossa.',
    invoiceNumberingSeriesReason: 'Muutoksen syy',
    invoiceNumberingSeriesReasonNote: 'Syyn tarkennus (valinnainen)',
    invoiceNumberingSeriesReasons: {
      legalRequirement: 'Lakisääteinen vaatimus',
      accountingRequirement: 'Kirjanpidon vaatimus',
      organizationalChange: 'Organisaatiomuutos',
      other: 'Muu perusteltu syy',
    },
    invoiceNumberingSeriesReplacedAt: 'Korvattu',
    invoiceNumberingSeriesValidation: {
      firstSequenceNumberInvalid:
        'Ensimmäisen numeron pitää olla vähintään 1.',
      fiscalYearStartMonthInvalid:
        'Tilikauden aloituskuukauden pitää olla välillä 1-12.',
      modeInvalid: 'Valitse kelvollinen numerointitapa.',
      reasonNoteInvalid:
        'Syyn tarkennus saa olla enintään 500 turvallista merkkiä.',
      safeFirstSequenceNumberRequired:
        'Valitse backendin laskema turvallinen vähimmäisnumero tai sitä suurempi numero.',
      sequencePaddingInvalid:
        'Numeron vähimmäispituuden pitää olla välillä 0-12.',
    },
    invoiceNumberingSettings: 'Numerointiasetukset',
    invoiceNumberingUsedWarning:
      'Numerointia on jo käytetty. Asetuksia ei voi muuttaa normaalisti, jotta laskunumerohistoria ei rikkoudu.',
    invoiceNumberingValidation: {
      firstSequenceNumberInvalid: 'Ensimmäisen numeron pitää olla vähintään 1.',
      fiscalYearStartMonthInvalid:
        'Tilikauden aloituskuukauden pitää olla välillä 1-12.',
      modeInvalid: 'Valitse kelvollinen numerointitapa.',
      sequencePaddingInvalid:
        'Numeron vähimmäispituuden pitää olla välillä 0-12.',
    },
    invoicePaymentDefaultInfo:
      'Näytetään oletusasetukset. Tallenna asetukset, jos haluat käyttää niitä uusien laskujen pohjana.',
    invoicePaymentDescription:
      'Määritä laskutuksen maksamiseen liittyvät oletukset. Uusi laskuluonnos voi myöhemmin ehdottaa näitä arvoja, mutta laskulle tallennetaan lopulta käyttäjän hyväksymä arvo.',
    invoicePaymentHeading: 'Maksuehdot ja viivästyskorko',
    invoicePaymentKicker: 'Laskutusasetukset',
    invoicePaymentLateInterest: 'Oletusviivästyskorko %',
    invoicePaymentLegacyInterest:
      'Tallennettu oletuskorko ylittää 100 %. Korjaa korko ennen asetusten tallentamista. Aiempien laskujen tiedot säilyvät ennallaan.',
    invoicePaymentLateInterestHelp:
      'Ohjelma hyväksyy arvot 0–100 % enintään kahden desimaalin tarkkuudella. Voit muuttaa oletusta laskukohtaisesti.',
    invoicePaymentLoading: 'Ladataan maksuehtoasetuksia...',
    invoicePaymentLoadError:
      'Maksuehtoasetuksia ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    invoicePaymentReminderPeriodDays: 'Huomautusaika päivinä',
    invoicePaymentReminderPeriodDaysHelp:
      'Esimerkiksi 8 tarkoittaa, että huomautusaika näkyy laskulla kahdeksana päivänä.',
    invoicePaymentSave: 'Tallenna maksuehtoasetukset',
    invoicePaymentSaveError:
      'Maksuehtoasetuksia ei voitu tallentaa. Tarkista tiedot ja yritä uudelleen.',
    invoicePaymentSaveSuccess: 'Maksuehtoasetukset tallennettu.',
    invoicePaymentSettings: 'Maksuehtoasetukset',
    invoicePaymentValidation: {
      latePaymentInterestInvalid:
        'Anna viivästyskorko väliltä 0–100 %, esimerkiksi 9,50.',
      reminderPeriodDaysInvalid:
        'Huomautusajan pitää olla kokonaisluku välillä 0-365.',
    },
    invoiceVatRatesKicker: 'Laskutusasetukset',
    invoiceVatRatesHeading: 'ALV-kannat',
    invoiceVatRatesDescription:
      'Ylläpidä uusilla laskuriveillä valittavia ALV-kantoja. Muutokset eivät muuta jo tallennettuja tai hyväksyttyjä laskuja.',
    invoiceVatRatesDefaultInfo:
      'Näytetään nykyinen oletuslista. Tallenna, jos haluat ottaa oman listan käyttöön.',
    invoiceVatRatesSettings: 'Valittavat ALV-kannat',
    invoiceVatRatesLoading: 'Ladataan ALV-kantoja...',
    invoiceVatRatesLoadError:
      'ALV-kantoja ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    invoiceVatRatesSaveError:
      'ALV-kantoja ei voitu tallentaa. Tarkista tiedot ja yritä uudelleen.',
    invoiceVatRatesSaveSuccess: 'ALV-kannat tallennettu.',
    invoiceVatRatesAdd: 'Lisää ALV-kanta',
    invoiceVatRatesRemove: 'Poista',
    invoiceVatRatesSave: 'Tallenna ALV-kannat',
    invoiceVatRatePercent: 'ALV %',
    invoiceVatRateLabel: 'Nimi',
    invoiceVatRateActive: 'Aktiivinen',
    invoiceVatRateDefault: 'Oletus',
    invoiceVatRateActions: 'Toiminnot',
    invoiceVatRatesValidation: {
      collectionInvalid: 'ALV-kantoja pitää olla 1–20.',
      defaultInvalid: 'Valitse yksi aktiivinen oletuskanta.',
      duplicateRate: 'Sama ALV-kanta on jo listalla.',
      labelInvalid: 'Anna nimelle 1–50 merkkiä yhdelle riville.',
      rateInvalid: 'Anna ALV-kanta väliltä 0–100 kahden desimaalin tarkkuudella.',
    },
    invalidHourlyRate: 'Tuntihinnan pitää olla euroina, esimerkiksi 65 tai 65,50.',
    invalidIban: 'IBAN-tilinumero ei ole kelvollinen.',
    invalidBic: 'BIC-koodi ei ole kelvollinen.',
    invalidBankName: 'Pankin nimi saa olla enintään 200 merkkiä.',
    invalidVatNumber: 'ALV-tunnuksen pitää olla muodossa FI ja 8 numeroa, esimerkiksi FI12345678.',
    invalidEmailSenderAddress: 'Lähettäjän sähköpostiosoite ei ole kelvollinen.',
    invalidEmailSmtpHost: 'SMTP-palvelimen osoite ei ole kelvollinen.',
    invalidEmailSmtpPort: 'SMTP-portin pitää olla kokonaisluku välillä 1-65535.',
    invalidEmailTestRecipient: 'Testivastaanottajan sähköpostiosoite ei ole kelvollinen.',
    iban: 'IBAN',
    loading: 'Ladataan oman yrityksen tietoja...',
    no: 'Ei',
    phone: 'Puhelin',
    website: 'Kotisivut',
    placeholderBusinessId: '1234567-8',
    placeholderBankName: 'Pankin nimi',
    placeholderBic: 'NDEAFIHH',
    placeholderCity: 'Kaupunki',
    placeholderCompanyName: 'Esimerkki Rakennus Oy',
    placeholderDefaultHourlyRate: '65,00',
    placeholderHourlyRateShortcut: 'työ',
    placeholderEmail: 'info@example.fi',
    placeholderEmailSenderAddress: 'laskutus@example.fi',
    placeholderEmailSenderName: 'Esimerkki Rakennus Oy',
    placeholderEmailSmtpHost: 'smtp.dnamail.fi',
    placeholderEmailSmtpPort: '587',
    placeholderEmailTestRecipientOverride: 'testi@example.fi',
    placeholderEmailUsername: 'laskutus@example.fi',
    placeholderIban: 'FI12 3456 7890 1234 56',
    placeholderPhone: '040 123 4567',
    placeholderWebsite: 'www.example.fi',
    placeholderPostalCode: '00100',
    placeholderStreetAddress: 'Katuosoite 1',
    placeholderVatNumber: 'FI12345678',
    postalCode: 'Postinumero',
    operationsDescription:
      'Tarkastele yrityksen tapahtumahistoriaa tai teknisiä tietoja silloin, kun niitä tarvitaan.',
    operationsKicker: 'Ylläpito',
    operationsTitle: 'Tuki ja historia',
    localUpdateTitle: 'Sovellus ja päivitykset',
    localUpdateDescription:
      'Tarkista paikallisen työpöytäsovelluksen versio ja valitse hallitulla medialla saatu Eky-päivityspaketti.',
    localUpdateUnavailable:
      'Paikallinen päivitystoiminto on käytettävissä vain Eky-työpöytäsovelluksessa.',
    localUpdateLoading: 'Tarkistetaan päivityksen tilaa...',
    localUpdateDiscarding: 'Poistetaan pakettivalintaa...',
    localUpdateError:
      'Päivityksen tilaa tai pakettia ei voitu käsitellä turvallisesti.',
    localUpdateCurrentVersion: 'Nykyinen versio',
    localUpdateBuild: 'Koontitunniste',
    localUpdateChannel: 'Julkaisukanava',
    localUpdateRollbackPackage: 'Palautuspaketti',
    localUpdateReady: 'Valmis',
    localUpdateMissing: 'Puuttuu',
    localUpdateCandidate: 'Valittu päivitys',
    localUpdateNoCandidate: 'Ei valittua päivitystä',
    localUpdatePhase: 'Päivityksen tila',
    localUpdateRecoveryPoint: 'Palautuspiste',
    localUpdateUnsignedWarning:
      'Pilot-päivitystä ei ole allekirjoitettu digitaalisesti. Käytä vain suoraan Eky-kehittäjältä hallitulla medialla saatua pakettia.',
    localUpdateSelectCurrent: 'Valitse nykyinen palautuspaketti',
    localUpdateSelectCandidate: 'Valitse päivityspaketti',
    localUpdateSelecting: 'Tarkistetaan pakettia...',
    localUpdateDiscard: 'Hylkää valittu päivitys',
    localUpdateStart: 'Aloita päivitys',
    localUpdateStarting: 'Valmistellaan päivitystä...',
    localUpdatePhaseIdle: 'Ei käynnissä olevaa päivitystä',
    localUpdatePhasePreparing: 'Valmistellaan',
    localUpdatePhaseApplying: 'Asennus käynnistyy',
    localUpdatePhaseValidating: 'Tarkistetaan asennusta',
    localUpdatePhaseAccepted: 'Hyväksytty',
    localUpdatePhaseNotApplied: 'Asenninta ei suoritettu',
    localUpdatePhaseRollingBack: 'Palautetaan aiempaa versiota',
    localUpdatePhaseRolledBack: 'Palautettu aiempaan versioon',
    localUpdatePhaseFailed: 'Päivitys epäonnistui',
    localUpdatePhaseRecoveryRequired: 'Manuaalinen palautus vaaditaan',
    localUpdateRecoveryNotStarted: 'Ei luotu',
    localUpdateRecoveryPending: 'Odottaa luontia',
    localUpdateRecoveryReady: 'Valmis',
    localUpdateRecoveryRequired: 'Palautustoimi vaaditaan',
    save: 'Tallenna',
    saveSuccess: 'Oman yrityksen tiedot tallennettu.',
    saving: 'Tallennetaan',
    streetAddress: 'Katuosoite',
    vatNumber: 'ALV-tunnus',
    vatNumberHelp:
      'Valinnainen. Tämä tallennetaan myöhemmin hyväksytylle laskulle myyjän ALV-tunnukseksi.',
    yes: 'Kyllä',
  },
  invoicing: {
    addRow: 'Lisää rivi',
    advancedInvoiceSettings: 'Laskun lisäasetukset',
    approveDraft: 'Hyväksy laskuksi',
    approveDraftConfirmAction: 'Hyväksy laskuksi',
    approveDraftConfirmationIntro:
      'Olet hyväksymässä laskuluonnoksen viralliseksi laskuksi.',
    approveDraftConfirmationLock:
      'Hyväksynnässä laskulle annetaan virallinen laskunumero ja viitenumero. Laskun tiedot snapshotataan ja luonnos lukitaan. Tämän jälkeen laskua ei voi enää muokata luonnoksena.',
    approveDraftConfirmationTitle: 'Hyväksynnän vahvistus',
    approveDraftError:
      'Laskua ei voitu hyväksyä. Tarkista laskun tiedot ja yritä uudelleen.',
    approveDraftNotFound:
      'Laskuluonnosta ei löytynyt tai se on jo hyväksytty.',
    approveDraftSuccess: 'Lasku hyväksyttiin.',
    approveDraftSuccessHelp:
      'Voit avata hyväksytyn laskun tarkistettavaksi ennen tulostus- ja PDF-vaihetta.',
    approveDraftUnsavedChanges: 'Tallenna muutokset ennen hyväksyntää.',
    approvedInvoiceKicker: 'Hyväksytty lasku',
    approvedInvoiceCount: 'Hyväksyttyjen laskujen määrä',
    approvedInvoiceList: 'Hyväksytyt laskut',
    approvedInvoiceListLoadError:
      'Hyväksyttyjä laskuja ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    approvedInvoiceLoadError:
      'Hyväksyttyä laskua ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    approvedInvoiceLoading: 'Ladataan hyväksyttyä laskua...',
    approvedInvoiceNotFound:
      'Hyväksyttyä laskua ei löytynyt.',
    approvedInvoiceOpenPrompt: 'Avaa hyväksytty lasku hyväksynnän jälkeen.',
    approvedInvoiceOpenPdf: 'Avaa PDF',
    approvedInvoicePdfCreate: 'Luo PDF',
    approvedInvoicePdfCreating: 'Luodaan PDF...',
    approvedInvoicePdfError:
      'PDF-tiedostoa ei voitu luoda tai avata. Yritä hetken kuluttua uudelleen.',
    approvedInvoicePreviewHelp:
      'Tämä on hyväksytyn laskun tarkistusnäkymä snapshot-tiedoista. Varsinainen tulostus- ja PDF-pohja tehdään seuraavassa vaiheessa.',
    approvedInvoicePreviewTitle: 'Hyväksytyn laskun katselu',
    approvedInvoices: 'Hyväksytyt',
    approvedInvoicesEmpty: 'Hyväksyttyjä laskuja ei ole vielä.',
    approvedInvoicesLoading: 'Ladataan hyväksyttyjä laskuja...',
    approvedAt: 'Hyväksytty',
    approvingDraft: 'Hyväksytään...',
    autosaveError: 'Automaattitallennus epäonnistui.',
    createDraftOutcomeUnknown:
      'Luonnos on saattanut tallentua. Tarkista luonnoslista ennen uuden luonnoksen luomista. Automaattinen ja käsin tehtävä tallennus on keskeytetty tässä lomakkeessa.',
    autosaveSaved: 'Tallennettu',
    autosaveSaving: 'Tallennetaan...',
    autosaveWaitingForValidForm:
      'Automaattitallennus odottaa kelvollisia tietoja.',
    backToDrafts: 'Takaisin luonnoksiin',
    basicInformation: 'Laskun perustiedot',
    basicInformationHelp:
      'Valitse asiakas ja täytä laskun perustiedot.',
    billingRecipient: 'Laskun vastaanottaja',
    billingRecipientHelp:
      'Valinnainen. Jos jätät tyhjäksi, laskun vastaanottaja on sama kuin asiakas.',
    billingRecipientPlaceholder: 'Sama kuin asiakas',
    businessId: 'Y-tunnus',
    copiedApprovedInvoice: 'Kopioidaan...',
    copyApprovedInvoice: 'Kopioi luonnokseksi',
    copyApprovedInvoiceConfirm:
      'Kopioidaanko lasku uudeksi luonnokseksi? Uusi luonnos saa myöhemmin oman laskunumeron ja viitenumeron.',
    copyApprovedInvoiceError:
      'Laskua ei voitu kopioida luonnokseksi. Yritä hetken kuluttua uudelleen.',
    cancel: 'Peruuta',
    cancelApprovedInvoice: 'Peru lasku',
    cancelApprovedInvoiceConflictError:
      'Laskua ei voi perua, koska sen tila tai toimitustilanne on muuttunut.',
    cancelApprovedInvoiceError:
      'Laskua ei voitu perua. Yritä hetken kuluttua uudelleen.',
    cancelApprovedInvoiceNumberHelp:
      'Kirjoita yllä näkyvä laskunumero täsmälleen vahvistukseksi.',
    cancelApprovedInvoiceNumberLabel: 'Vahvista laskunumero',
    cancelApprovedInvoiceReasonLabel: 'Peruutuksen syy',
    cancelApprovedInvoiceTitle: 'Peru hyväksytty lasku',
    cancelApprovedInvoiceValidationError:
      'Tarkista laskunumero ja peruutuksen syy.',
    cancelApprovedInvoiceWarning:
      'Peruutus säilyttää laskunumeron ja laskun tiedot, mutta laskua ei voi enää muokata tai toimittaa.',
    cancellingApprovedInvoice: 'Peruutetaan...',
    cancelledInvoiceCount: 'Peruttujen laskujen määrä',
    cancelledInvoiceList: 'Perutut laskut',
    cancelledInvoiceListLoadError:
      'Peruttuja laskuja ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    cancelledInvoices: 'Perutut',
    cancelledInvoicesEmpty: 'Peruttuja laskuja ei ole.',
    cancelledInvoicesLoading: 'Ladataan peruttuja laskuja...',
    confirmApprovedInvoiceCancellation: 'Vahvista peruutus',
    createCreditDraft: 'Hyvitä lasku',
    createCreditDraftConfirm:
      'Luodaanko tästä lähetetystä laskusta hyvitysluonnos? Voit rajata hyvitettävät rivit ja määrät ennen hyväksyntää.',
    creatingCreditDraft: 'Luodaan hyvitysluonnosta...',
    creditDraftConflictError:
      'Hyvitysluonnosta ei voi luoda tai muuttaa, koska laskun tila tai jäljellä oleva hyvitysmäärä on muuttunut.',
    creditDraftApprovalConflict:
      'Hyvityslaskua ei voitu hyväksyä, koska alkuperäisen laskun tila tai jäljellä oleva hyvitysmäärä on muuttunut. Päivitä hyvitysluonnos ennen uutta yritystä.',
    creditDraftApprovalError:
      'Hyvityslaskua ei voitu hyväksyä. Yritä hetken kuluttua uudelleen.',
    creditDraftApprovalHelp:
      'Nykyiset muutokset tallennetaan ensin. Hyväksynnässä hyvityslasku saa oman laskunumeron, eikä toimintoa tehdä automaattisesti.',
    creditDraftApprovalTitle: 'Hyväksytäänkö hyvityslasku?',
    creditDraftApprovalConfirm: 'Hyväksy hyvityslasku',
    creditDraftApprove: 'Hyväksy hyvityslasku',
    creditDraftApproving: 'Hyväksytään hyvityslaskua...',
    creditDraftError:
      'Hyvitysluonnosta ei voitu käsitellä. Yritä hetken kuluttua uudelleen.',
    creditedInvoiceCount: 'Hyvitettyjen laskujen määrä',
    creditedInvoiceList: 'Hyvitetyt laskut',
    creditedInvoiceListLoadError:
      'Hyvitettyjä laskuja ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    creditedInvoices: 'Hyvitetyt',
    creditedInvoicesEmpty: 'Hyvitettyjä tai osittain hyvitettyjä laskuja ei ole.',
    creditedInvoicesLoading: 'Ladataan hyvitettyjä laskuja...',
    confirmInvoicePaid: 'Merkitse maksetuksi',
    confirmRevertInvoicePayment: 'Poista maksumerkintä',
    creditDraftFacts: 'Hyvitysluonnoksen perustiedot',
    creditDraftHelp: (invoiceNumber: string, invoiceDate: string) =>
      `Hyvitys kohdistuu laskuun ${invoiceNumber}, päiväys ${invoiceDate}. Backend laskee hyvityksen lopulliset summat alkuperäisen laskun snapshotista.`,
    creditDraftIncludeLine: 'Hyvitä rivi',
    creditDraftAddManualLine: 'Lisää vapaa hyvitysrivi',
    creditDraftManualLine: 'Vapaa hyvitysrivi',
    creditDraftRemoveManualLine: 'Poista rivi',
    creditDraftKicker: 'Hyvitysluonnos',
    creditDraftLines: 'Hyvitettävät laskurivit',
    creditDraftLinesHelp:
      'Valitse hyvitettävät rivit ja anna enintään jäljellä oleva määrä. Hinta, ALV, alennus ja yksikkö tulevat alkuperäiseltä laskulta.',
    creditDraftLoading: 'Avataan hyvitysluonnosta...',
    creditDraftMaximumQuantity: (quantity: string, unit: string) =>
      `Enintään ${quantity} ${unit}`,
    creditDraftNotFound:
      'Hyvitysluonnosta tai sen alkuperäistä laskua ei löytynyt.',
    creditDraftOpenPrompt: 'Valitse avattava hyvitysluonnos listasta.',
    creditDraftQuantity: 'Hyvitettävä määrä',
    creditDraftRefundIban: 'Palautustili (IBAN)',
    creditDraftRefundIbanHelp:
      'Valinnainen tili, jolle asiakkaalle palautettava maksu ohjataan. Tyhjä arvo ei näy hyvityslaskulla.',
    creditDraftRefundIbanPlaceholder: 'FI12 3456 7890 1234 56',
    creditDraftSave: 'Tallenna hyvitysluonnos',
    creditDraftSaveSuccess: 'Hyvitysluonnoksen muutokset tallennettu.',
    creditDraftSavedLineTotal: 'Tallennettu hyvitys',
    creditDraftSaving: 'Tallennetaan hyvitysluonnosta...',
    creditDraftSourceInvoice: 'Alkuperäinen lasku',
    creditDraftTitle: 'Muokkaa hyvitysluonnosta',
    creditDraftTotalsHelp:
      'Näytetyt summat ovat viimeksi backendissä tallennetut hyvityssummat. Muutokset lasketaan uudelleen tallennettaessa.',
    creditDraftValidationError:
      'Tarkista hyvitysrivit, määrät, hinnat, ALV-kannat ja mahdollinen palautustili.',
    creditedInvoiceDate: 'Alkuperäisen laskun päiväys',
    creditedInvoiceNumber: 'Alkuperäinen lasku',
    creditInvoice: 'Hyvityslasku',
    creditInvoiceKicker: 'Hyväksytty hyvityslasku',
    creditContextLoadError:
      'Laskun hyvitystilannetta ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    creditContextLoading: 'Ladataan hyvitystilannetta...',
    creditRelations: 'Laskun hyvitykset',
    noRelatedCreditInvoices: 'Laskuun ei liity hyväksyttyjä hyvityslaskuja.',
    openActiveCreditDraft: 'Avaa keskeneräinen hyvitysluonnos',
    openCreditedInvoice: (invoiceNumber: string) =>
      `Avaa alkuperäinen lasku ${invoiceNumber}`,
    creditStatus: 'Hyvitystilanne',
    creditStatusFull: 'Hyvitetty kokonaan',
    creditStatusNone: 'Ei hyvityksiä',
    creditStatusPartial: 'Osittain hyvitetty',
    remainingCreditableAmount: (amount: string) =>
      `Hyvitettävissä ${amount}`,
    remainingCreditableLabel: 'Hyvitettävissä jäljellä',
    customer: 'Asiakas',
    customerEmpty: 'Asiakkaita ei ole',
    customerEmptyHelp:
      'Luo ensin asiakas asiakaskortistossa ja palaa sitten laskulle.',
    customerDefaultHourlyRate: 'Käytetään oman yrityksen oletustuntihintaa',
    customerHourlyRate: 'Asiakaskohtainen tuntihinta',
    customerInactive: 'passivoitu',
    customerLoadError:
      'Asiakkaita ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    createInvoiceCustomerUnavailable:
      'Laskua ei voitu avata valitulle asiakkaalle. Asiakas voi olla poistunut käytöstä tai sitä ei löytynyt.',
    customerLoading: 'Ladataan asiakkaita...',
    customerNotFound: 'Asiakasta ei löytynyt',
    customerLoadingHelp: 'Asiakaslista haetaan paikalliselta backendiltä.',
    customerPickerHelp:
      'Valitse laskutettava asiakas asiakasnumeron ja nimen perusteella.',
    customerNoMatches: 'Haulla ei löytynyt asiakkaita',
    customerPlaceholder: 'Valitse asiakas',
    customerSearch: 'Hae asiakasta',
    customerSearchPlaceholder: 'Hae numerolla tai nimellä',
    customerUnavailable: 'Asiakaslista ei ole käytettävissä',
    companySettingsLoadError:
      'Tuntihinnan pikavalintaa ei voitu ladata. Voit syöttää hinnan käsin.',
    selectedCustomerKicker: 'Valittu asiakas',
    draftCount: 'Laskuluonnosten määrä',
    draftList: 'Laskuluonnoslista',
    drafts: 'Luonnokset',
    deleteDraft: 'Poista laskuluonnos',
    deleteDraftCancel: 'Peruuta',
    deleteDraftConfirm: 'Haluatko varmasti poistaa laskuluonnoksen?',
    deleteDraftConfirmAction: 'Poista luonnos',
    deleteDraftError:
      'Laskuluonnosta ei voitu poistaa. Yritä hetken kuluttua uudelleen.',
    deletingDraft: 'Poistetaan...',
    deliveryAddressText: 'Toimitus / kohde',
    deliveryAddressTextHelp:
      'Näkyy myöhemmin laskulla työn kohteena tai toimitusosoitteena.',
    deliveryAddressTextPlaceholder: 'Työn kohde tai toimitusosoite',
    dueDate: 'Eräpäivä',
    editApprovedInvoice: 'Muokkaa laskua',
    editInvoice: 'Muokkaa laskuluonnosta',
    editInvoiceKicker: 'Tallennettu luonnos',
    empty: 'Laskuluonnoksia ei ole vielä.',
    invoice: 'Lasku',
    invoiceAdditionalDetailsPreview: 'Laskulla näkyvät työn lisätiedot',
    invoiceDate: 'Laskun päiväys',
    invoiceEmailAttachment: 'Liite',
    invoiceEmailPreservedAttachmentOpen: 'Avaa säilytetty PDF-liite',
    invoiceEmailAttachmentOpening: 'Avataan PDF-liitettä…',
    invoiceEmailAttachmentOpenError:
      'PDF-liitettä ei voitu avata. Yritä uudelleen. Selaimessa salli myös tämän sovelluksen ponnahdusikkunat.',
    invoiceEmailBody: 'Viestin sisältö',
    invoiceEmailBodyRequired: 'Kirjoita viestin sisältö.',
    invoiceEmailBodyTooLong: 'Viestin sisältö on liian pitkä.',
    invoiceEmailCc: 'Kopio / Cc',
    invoiceEmailCcInvalid:
      'Anna kelvollinen kopion sähköpostiosoite tai jätä kenttä tyhjäksi.',
    invoiceEmailCcTooLong: 'Kopion sähköpostiosoite on liian pitkä.',
    invoiceEmailDryRunBadge: 'Valmis vahvistettavaksi',
    invoiceEmailEditHelp:
      'Voit muokata vastaanottajaa, kopiota, otsikkoa ja viestiä. Tarkista tiedot huolellisesti ennen lähettämistä.',
    invoiceEmailDryRunHelp:
      'Sähköposti lähetetään vasta, kun painat Lähetä lasku. Desktop-sovellus pyytää lisäksi vahvistuksen suojatussa ikkunassa.',
    invoiceEmailDryRunKicker: 'Laskun sähköposti',
    invoiceEmailDryRunSend: 'Kuivaharjoittele lähetys',
    invoiceEmailDryRunSending: 'Kirjataan kuivaharjoittelua...',
    invoiceEmailDryRunSendError:
      'Sähköpostin kuivaharjoittelua ei voitu kirjata. Yritä hetken kuluttua uudelleen.',
    invoiceEmailDryRunSendSuccess:
      'Kuivaharjoittelu kirjattiin. Sähköpostia ei lähetetty.',
    invoiceEmailDryRunValidationError:
      'Tarkista vastaanottaja, kopio, otsikko ja viestin sisältö.',
    invoiceEmailNoRecipient: 'Vastaanottajan sähköpostia ei ole asetettu',
    invoiceIssuanceReadinessChecking: 'Tarkistetaan tietoja...',
    invoiceIssuanceReadinessError:
      'Laskun hyväksyntävalmiutta ei voitu tarkistaa. Yritä hetken kuluttua uudelleen.',
    invoiceIssuanceReadinessIntro:
      'Täydennä seuraavat tiedot ennen laskun hyväksymistä:',
    invoiceIssuanceReadinessIssue: {
      billingRecipientAddressMissing:
        'Täydennä laskun vastaanottajan osoite asiakaskortille.',
      billingRecipientNameMissing:
        'Täydennä laskun vastaanottajan nimi asiakaskortille.',
      companyAddressMissing: 'Täydennä oman yrityksen osoite.',
      companyBusinessIdMissing: 'Täydennä oman yrityksen Y-tunnus.',
      companyIbanMissing: 'Täydennä oman yrityksen IBAN-tilinumero.',
      companyNameMissing: 'Täydennä oman yrityksen nimi.',
      companyVatNumberMissing: 'Täydennä oman yrityksen ALV-tunnus.',
      customerAddressMissing: 'Täydennä asiakkaan osoite asiakaskortille.',
      customerNameMissing: 'Täydennä asiakkaan nimi asiakaskortille.',
      invoiceNumberingSettingsMissing:
        'Tallenna laskunumeroinnin asetukset Oma yritys -näkymässä.',
    },
    invoiceIssuanceReadinessTitle: 'Laskun tiedot ovat puutteelliset',
    invoiceLegacyDeliveryReviewRequired:
      'Vanhan laskun lähetyshistoria vaatii tarkistuksen ennen muokkausta tai uutta lähetystä. Lasku ja historia säilyvät. Älä lähetä laskua uudelleen ennen selvitystä.',
    invoiceEmailPrepare: 'Valmistele sähköposti',
    invoiceEmailPrepareError:
      'Sähköpostiluonnosta ei voitu valmistella. Yritä hetken kuluttua uudelleen.',
    invoiceEmailPreparing: 'Valmistellaan...',
    invoiceEmailPreviewTitle: 'Sähköpostin esikatselu',
    invoiceEmailRecipientInvalid:
      'Anna kelvollinen vastaanottajan sähköpostiosoite.',
    invoiceEmailRecipientRequired: 'Anna vastaanottajan sähköpostiosoite.',
    invoiceEmailRecipientTooLong:
      'Vastaanottajan sähköpostiosoite on liian pitkä.',
    invoiceEmailSubject: 'Otsikko',
    invoiceEmailSubjectInvalid: 'Tarkista sähköpostin otsikko.',
    invoiceEmailSubjectInput: 'Sähköpostin otsikko',
    invoiceEmailSubjectRequired: 'Anna sähköpostin otsikko.',
    invoiceEmailSmtpTestActualRecipient: 'Todellinen testivastaanottaja',
    invoiceEmailSmtpTestConflict:
      'SMTP-testilähetys on jo käynnissä, valtuutus vanheni tai lyhyt varoaika on voimassa. Odota hetki ja valmistele lähetys uudelleen.',
    invoiceEmailSmtpTestError:
      'SMTP-testilähetystä ei voitu tehdä. Laskua ei merkitty lähetetyksi.',
    invoiceEmailSmtpTestHelp:
      'Testilähetys käyttää vain alla näkyvää testivastaanottajaa. Vastaanottaja- ja Cc-kenttiä ei käytetä SMTP-testin toimitusosoitteina, eikä laskua merkitä lähetetyksi.',
    invoiceEmailSmtpTestMissingRecipient:
      'Aseta ensin Oma yritys -näkymässä sähköpostin testivastaanottaja.',
    invoiceEmailSmtpTestProfileMissing:
      'Valitse ensin Oma yritys -näkymässä sähköpostin lähetystavaksi DNA SMTP.',
    invoiceEmailSmtpTestSecretMissing:
      'Aseta SMTP-salasana turvallisessa Eky-työpöytäsovelluksessa. Selainkehityksessä oikea DNA SMTP -testi ei ole käytettävissä.',
    invoiceEmailSmtpTestSettingsIncomplete:
      'Täydennä Oma yritys -näkymässä lähettäjän osoite, SMTP-käyttäjätunnus ja testivastaanottaja.',
    invoiceEmailSmtpTestSettingsLoading:
      'Tarkistetaan DNA SMTP -testin asetuksia...',
    invoiceEmailSmtpTestSettingsUnavailable:
      'DNA SMTP -testin asetuksia ei voitu tarkistaa turvallisesti.',
    invoiceEmailSmtpTestOutcomeUnknown:
      'SMTP-testin lopputulosta ei voitu varmistaa. Älä yritä heti uudelleen, vaan tarkista testipostilaatikko ja toimitustapahtuma.',
    invoiceEmailSmtpTestSend: 'Lähetä hallittu SMTP-testi',
    invoiceEmailSmtpTestSending: 'Lähetetään testivastaanottajalle...',
    invoiceEmailSmtpTestSuccess: 'SMTP-testi lähetettiin osoitteeseen',
    invoiceEmailSmtpCancelled: 'Sähköpostilähetys peruutettiin.',
    invoiceEmailSmtpConflict:
      'Lähetys on jo käynnissä, vahvistus vanheni tai lyhyt varoaika on voimassa. Odota hetki ja valmistele lähetys uudelleen.',
    invoiceEmailSmtpPersistentConflict:
      'Laskulla on toimitusyritys, jonka lopputulosta ei ole varmistettu. Tarkista toimitushistoria ennen uutta lähetystä.',
    invoiceEmailSmtpError:
      'Laskun sähköpostia ei voitu lähettää. Laskua ei merkitty lähetetyksi.',
    invoiceEmailSmtpCommittedReadFailed:
      'Lasku lähetettiin, mutta päivitettyjen tietojen lukeminen epäonnistui. Älä lähetä laskua uudelleen tämän ilmoituksen vuoksi. Avaa lasku uudelleen ja tarkista toimitushistoria.',
    invoiceEmailSmtpOutcomeUnknown:
      'Lähetyksen lopputulosta ei voitu varmistaa. Älä lähetä heti uudelleen. Tarkista toimitushistoria ja varmista vastaanottajalta toimituksen tila.',
    invoiceEmailSmtpProfileMissing:
      'Valitse ensin Oma yritys -näkymässä sähköpostin lähetystavaksi DNA SMTP.',
    invoiceEmailSmtpSecretMissing:
      'Aseta SMTP-salasana turvallisessa Eky-työpöytäsovelluksessa.',
    invoiceEmailSmtpSettingsIncomplete:
      'Täydennä Oma yritys -näkymässä lähettäjän osoite ja SMTP-käyttäjätunnus.',
    invoiceEmailSmtpSettingsLoading:
      'Tarkistetaan sähköpostilähetyksen asetuksia...',
    invoiceEmailSmtpSettingsUnavailable:
      'Sähköpostilähetyksen asetuksia ei voitu tarkistaa turvallisesti.',
    invoiceEmailSmtpSend: 'Lähetä lasku',
    invoiceEmailSmtpResend: 'Lähetä uudelleen',
    invoiceEmailSmtpSending: 'Lähetetään...',
    invoiceEmailSmtpSendSuccess: 'Lasku lähetettiin ja merkittiin lähetetyksi.',
    invoiceEmailSmtpResendSuccess: 'Lasku lähetettiin uudelleen.',
    invoiceEmailTestTools: 'Testitoiminnot',
    invoiceEmailTo: 'Vastaanottaja',
    invoiceEmailToInput: 'Vastaanottajan sähköposti',
    invoiceEmailCcSameAsRecipient:
      'Vastaanottaja ja kopion saaja eivät voi olla sama osoite.',
    invoiceDeliveryHistory: 'Toimitushistoria',
    invoiceDeliveryPdf: 'Tapahtuman PDF',
    invoiceDeliveryPdfOpen: 'Avaa tapahtuman PDF',
    invoiceDeliveryPdfOpenError:
      'Tapahtuman PDF:ää ei voitu avata. Tarkista toimitushistoria ja yritä avaamista uudelleen.',
    invoiceDeliveryModes: {
      customer: 'Asiakaslähetys',
      smtpTest: 'Testilähetys itselle',
      dryRun: 'Kuivaharjoittelu',
      manual: 'Manuaalinen toimitus',
      legacyUnknown: 'Vanha tapahtuma, tarkoitus ei tiedossa',
    },
    invoiceDeliveryDocumentSources: {
      revision: 'Toimitusversioon sidottu PDF',
      preservedLegacy: 'Säilytetty vanhan laskun PDF',
      legacyOriginal: 'Vanha PDF-viite; aiemman lähetyksen sisältöä ei ole todennettu.',
      legacyMissingDocument: 'Vanhalla tapahtumalla ei ole PDF-viitettä.',
    },
    invoiceDeliveryHistoryEmpty: 'Laskulle ei ole vielä toimitustapahtumia.',
    invoiceDeliveryHistoryError:
      'Laskun toimitushistoriaa ei voitu ladata turvallisesti.',
    invoiceDeliveryHistoryFailure: 'Toimitus epäonnistui.',
    invoiceDeliveryHistoryLoading: 'Ladataan toimitushistoriaa...',
    invoiceDeliveryHistoryOutcomeUnknown:
      'Toimituksen lopputulosta ei voitu varmistaa.',
    invoiceDeliveryMethod: 'Toimitustapa',
    invoiceDeliveryMethods: {
      email: 'Sähköposti',
      manual: 'Muu käsin toimitettu',
      other: 'Muu',
      print: 'Tulostettu',
    },
    invoiceDeliveryProvider: 'Palvelu',
    invoiceDeliveryProviders: {
      dryRun: 'Kuivaharjoittelu',
      gmail: 'Gmail',
      manual: 'Käsin',
      microsoft: 'Microsoft',
      other: 'Muu',
      smtp: 'SMTP',
    },
    invoiceDeliveryStatuses: {
      attempted: 'Käynnissä',
      failed: 'Epäonnistui',
      outcomeUnknown: 'Lopputulos epäselvä',
      prepared: 'Valmisteltu',
      succeeded: 'Onnistui',
    },
    listFilters: 'Laskulistan suodattimet',
    listFiscalYearStart: 'Tilikauden alkamisvuosi',
    listMonth: 'Kuukausi',
    listNextPage: 'Seuraava',
    listPageLabel: (page: number, totalPages: number) =>
      `Sivu ${page} / ${totalPages}`,
    listPages: 'Laskulistan sivut',
    listPageSize: 'Rivejä sivulla',
    listPeriod: 'Ajanjakso',
    listPeriodAll: 'Kaikki',
    listPeriodFiscalYear: 'Tilikausi',
    listPeriodMonth: 'Kuukausi',
    listPreviousPage: 'Edellinen',
    listSort: 'Järjestys',
    listSortCustomer: 'Asiakas A–Ö',
    listSortDueDate: 'Eräpäivä ensin',
    listSortNewest: 'Uusimmat ensin',
    listSortOldest: 'Vanhimmat ensin',
    invoiceDeliveryTime: 'Aika',
    notApplicable: 'Ei käytössä',
    invoiceNumber: 'Laskunumero',
    invoiceRecipient: 'Laskun vastaanottaja',
    invoicePreviewOpen: 'Avaa hyväksytty lasku',
    invoiceRows: 'Laskurivit',
    invoiceRowsHelp:
      'Lisää laskutettavat työt ja tuotteet riveittäin. Summat tarkistetaan backendissä tallennettaessa.',
    markApprovedInvoiceSent: 'Merkitse käsin toimitetuksi',
    markingApprovedInvoiceSent: 'Merkitään toimitetuksi...',
    markApprovedInvoiceSentConfirm:
      'Merkitäänkö lasku käsin toimitetuksi? Lähetettyä laskua ei voi enää palauttaa muokattavaksi.',
    markApprovedInvoiceSentError:
      'Laskua ei voitu merkitä lähetetyksi. Yritä hetken kuluttua uudelleen.',
    fillDummyInvoice: 'Täytä testilasku',
    invoicePaymentSettingsLoadError:
      'Laskutuksen oletusarvoja ei voitu ladata. Voit syöttää arvot käsin.',
    invoiceVatRatesLoadError:
      'ALV-kantoja ei voitu ladata. Nykyiset oletuskannat ovat käytettävissä.',
    invoiceVatRatesDefaultNotice:
      'Käytössä ovat oletusarvoiset ALV-kannat. Voit tallentaa oman ALV-kantalistan Oma yritys -näkymässä.',
    hourlyRateShortcutHelpPrefix: 'Pikavalinta',
    hourlyRateShortcutHelpSuffix:
      'täyttää valitun asiakkaan tuntihinnan kerran automaattisesti.',
    latePaymentInterest: 'Viivästyskorko %',
    latePaymentInterestHelp:
      'Ohjelma hyväksyy arvot 0–100 % enintään kahden desimaalin tarkkuudella. Tyhjä kenttä käyttää yrityksen oletusta.',
    latePaymentInterestPlaceholder: 'esim. 9,50',
    invoiceTotals: 'Laskun summat',
    invoiceTotalsLater:
      'Summat lasketaan backendin sääntöjen mukaan tallennusvaiheessa.',
    invoiceTotalsPreviewHelp:
      'Esikatselu auttaa tarkistamaan rivit. Backend laskee lopulliset summat tallennuksessa.',
    invoiceTotalsUnavailable:
      'Summia ei voida näyttää ennen kuin rivit ovat kelvollisia.',
    grossTotal: 'Brutto',
    loadError: 'Laskuluonnoksia ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    loading: 'Ladataan laskuluonnoksia...',
    newInvoice: 'Uusi lasku',
    newInvoiceKicker: 'Laskuluonnos',
    netAmount: 'Netto',
    netTotal: 'Veroton',
    notSet: 'Ei asetettu',
    note: 'Lisätieto',
    notePlaceholder: 'Laskulla näkyvä saate tai lisätieto',
    orderNumber: 'Tilausnumero',
    orderNumberPlaceholder: 'Asiakkaan tilausnumero',
    paymentTermDays: 'Maksuehto päivinä',
    paymentDetails: 'Maksutiedot',
    postalCodeAndCity: 'Postinumero ja kaupunki',
    priceInputGross: 'Verollinen hinta',
    priceInputMode: 'Hintojen syöttötapa',
    priceInputNet: 'Veroton hinta',
    performanceDate: 'Suorituspäivä',
    performancePeriod: 'Suoritusajankohta',
    performancePeriodDateRange: 'Laskutusjakso',
    performancePeriodEnd: 'Jakson loppupäivä',
    performancePeriodInvoiceDate: 'Sama kuin laskun päivä',
    performancePeriodSingleDate: 'Yksittäinen suorituspäivä',
    performancePeriodStart: 'Jakson alkupäivä',
    referenceNumber: 'Viitenumero',
    reverseChargeApprovalConfirmation: (
      customerName: string,
      businessId: string,
    ) =>
      `Vahvistan, että rakennusalan käännetty verovelvollisuus soveltuu juridiselle ostajalle ${customerName} (${businessId}).`,
    reverseChargeBusinessIdMissing: 'Y-tunnus puuttuu',
    reverseChargeCustomerEligibilityError:
      'Käännetty verovelvollisuus vaatii yritysasiakkaan ja tämän Y-tunnuksen.',
    reverseChargeCustomerMissing: 'Asiakasta ei ole valittu',
    reverseChargeLegalCustomer: 'Juridinen ostaja',
    reverseChargeNetOnlyError:
      'Käännetty verovelvollisuus sallii vain verottomien hintojen syöttämisen.',
    reverseChargeNetOnlyHelp:
      'Käännetyssä verovelvollisuudessa hinnat syötetään verottomina.',
    reverseChargeNoSellerVat:
      'Myyjän laskulle lisäämä arvonlisävero on 0,00 €. Ostaja vastaa veron käsittelystä.',
    reverseChargeWarning:
      'Valitse tämä vain, kun rakennusalan käännetyn verovelvollisuuden ehdot täyttyvät. Ohjelma ei päättele soveltuvuutta automaattisesti.',
    reverseChargeWarningTitle: 'Tarkista verokäsittely huolellisesti',
    reopenApprovedInvoiceConfirm:
      'Tämä lasku on jo hyväksytty ja sillä on laskunumero. Muokkaus kirjataan tapahtumahistoriaan ja lasku palautetaan luonnokseksi korjausta varten. Jatketaanko?',
    reopenApprovedInvoiceError:
      'Laskua ei voitu palauttaa muokattavaksi. Yritä hetken kuluttua uudelleen.',
    reopeningApprovedInvoice: 'Palautetaan...',
    reminderPeriodDays: 'Huomautusaika päivinä',
    reminderPeriodDaysHelp:
      'Tyhjä kenttä käyttää oman yrityksen laskutusasetusten oletusta.',
    reminderPeriodDaysPlaceholder: 'esim. 8',
    discountFixed: 'Euromäärä',
    discountNone: 'Ei alennusta',
    discountPercentage: 'Prosentti',
    keepOneRow: 'Laskulla pitää olla vähintään yksi rivi.',
    removeRow: 'Poista',
    row: 'Rivi',
    rowActions: 'Toiminnot',
    rowCode: 'Koodi',
    rowDescription: 'Nimike',
    rowDescriptionPlaceholder: 'Työn tai tuotteen kuvaus',
    rowCustomUnit: 'Oma yksikkö',
    rowCustomUnitPlaceholder: 'oma',
    rowDiscountType: 'Alennus',
    rowDiscountValue: 'Alennuksen arvo',
    rowDiscountValuePlaceholder: '0,00',
    toggleRowDiscount: 'Alennus',
    rowQuantity: 'Määrä',
    rowTotal: 'Rivin summa',
    rowUnit: 'Yksikkö',
    rowUnitPrice: 'Yksikköhinta',
    rowUnitPricePlaceholder: '0,00',
    rowVat: 'ALV %',
    seller: 'Myyjä',
    save: 'Tallenna',
    saveDraft: 'Tallenna luonnos',
    saveDraftChanges: 'Tallenna muutokset',
    saveDraftChangesSuccess: 'Laskuluonnoksen muutokset tallennettu.',
    saveDraftError:
      'Laskuluonnosta ei voitu tallentaa. Tarkista tiedot ja yritä uudelleen.',
    saveDraftLater: 'Tallennus otetaan käyttöön vaiheessa 5.',
    saveDraftSuccess: 'Laskuluonnos tallennettu.',
    savingDraftChanges: 'Tallennetaan muutoksia...',
    savingDraft: 'Tallennetaan luonnosta...',
    hiddenSentInvoiceCount: 'Listalta poistettujen lähetettyjen laskujen määrä',
    hiddenSentInvoices: 'Listalta poistetut',
    hiddenSentInvoiceList: 'Poistetut lähetetyt laskut',
    hiddenSentInvoicesEmpty: 'Listalta poistettuja lähetettyjä laskuja ei ole.',
    hiddenSentInvoicesLoading: 'Ladataan listalta poistettuja laskuja...',
    hiddenSentInvoiceListLoadError: 'Listalta poistettuja laskuja ei voitu ladata.',
    hideInvoice: 'Poista listalta',
    restoreInvoice: 'Palauta listalle',
    restoreBeforeOpening: 'Palauta lasku listalle ennen käsittelyä.',
    hideInvoiceTitle: (number: string) => `Poistetaanko lasku ${number} listalta?`,
    restoreInvoiceTitle: (number: string) => `Palautetaanko lasku ${number} listalle?`,
    hideInvoiceDescription:
      'Lasku ja sen hyvityslaskut poistuvat laskutuksen, asiakkaan ja laskutettavan tavallisilta listoilta.',
    restoreInvoiceDescription:
      'Lasku ja sen hyvityslaskut palaavat laskutuksen, asiakkaan ja laskutettavan tavallisille listoille.',
    hiddenInvoiceRecovery:
      'Palautusta varten valitse Oma yritys -näkymässä ”Näytä poistetut lähetetyt laskut”.',
    invoiceVisibilityPreserved:
      'Laskunumero, PDF-tiedostot, lähetystiedot ja maksutila säilyvät ennallaan.',
    invoiceVisibilityCredits: (numbers: string) => `Mukana olevat hyvityslaskut: ${numbers}.`,
    invoiceVisibilityUnpaid: (amount: string) => `Huomaa, että laskulla on maksamatta ${amount}.`,
    invoiceVisibilityConfirmation: (number: string) =>
      `Vahvista kirjoittamalla alkuperäinen laskunumero ${number}`,
    invoiceVisibilitySaving: 'Päivitetään laskun näkyvyyttä...',
    invoiceVisibilityError:
      'Muutosta ei voitu varmistaa. Tarkista laskun sijainti listoilla ennen uutta yritystä.',
    invoiceHidden: 'Lasku poistettiin listalta.',
    invoiceRestored: 'Lasku palautettiin listalle.',
    invoiceVisibilityClose: 'Sulje',
    sentInvoiceCount: 'Lähetettyjen laskujen määrä',
    sentInvoiceList: 'Lähetetyt laskut',
    sentInvoices: 'Lähetetyt',
    sentInvoicesEmpty: 'Lähetettyjä laskuja ei ole vielä.',
    sentInvoicesLoading: 'Ladataan lähetettyjä laskuja...',
    sentInvoiceListLoadError:
      'Lähetettyjä laskuja ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    paidInvoiceCount: 'Maksettujen laskujen määrä',
    paidInvoiceList: 'Maksetut laskut',
    paidInvoiceListLoadError:
      'Maksettuja laskuja ei voitu ladata. Yritä hetken kuluttua uudelleen.',
    paidInvoices: 'Maksetut',
    paidInvoicesEmpty: 'Maksettuja laskuja ei ole vielä.',
    paidInvoicesLoading: 'Ladataan maksettuja laskuja...',
    openDraftError:
      'Laskuluonnosta ei voitu avata. Yritä hetken kuluttua uudelleen.',
    openDraftPrompt: 'Valitse avattava laskuluonnos listasta.',
    openingDraft: 'Avataan laskuluonnosta...',
    open: 'Avaa',
    status: 'Tila',
    statusApproved: 'Hyväksytty',
    statusCancelled: 'Peruutettu',
    statusCredited: 'Hyvitetty',
    statusCreditDraft: 'Hyvitysluonnos',
    statusDraft: 'Luonnos',
    statusPaid: 'Maksettu',
    statusSent: 'Lähetetty',
    invoicePaymentAmount: 'Maksettu määrä',
    invoicePaymentConflictError:
      'Laskun maksutila on muuttunut tai laskua ei voi merkitä maksetuksi.',
    invoicePaymentDate: 'Maksupäivä',
    invoicePaymentDateError: 'Tarkista maksupäivä.',
    invoicePaymentEligibilityLoading:
      'Tarkistetaan jäljellä oleva maksettava määrä...',
    invoicePaymentMarkedSuccess: 'Lasku merkittiin maksetuksi.',
    invoicePaymentPaid: 'Maksettu',
    invoicePaymentPermissionError:
      'Sinulla ei ole oikeutta muuttaa laskun maksutilaa.',
    invoicePaymentRemainingAmount: 'Jäljellä maksettavaa',
    invoicePaymentRevertedSuccess: 'Maksumerkintä poistettiin.',
    invoicePaymentSource: 'Merkintätapa',
    invoicePaymentSourceManual: 'Manuaalinen merkintä',
    invoicePaymentTitle: 'Maksutila',
    invoicePaymentUnpaid: 'Avoin',
    invoicePaymentUpdateError:
      'Laskun maksutilaa ei voitu päivittää. Yritä hetken kuluttua uudelleen.',
    markInvoicePaid: 'Merkitse maksetuksi',
    markInvoicePaidConfirmation:
      'Vahvista laskunumero, jäljellä oleva määrä ja maksupäivä ennen merkintää.',
    revertInvoicePaymentConfirmation:
      'Poistetaanko maksumerkintä? Maksuhistoria säilyy tapahtumissa.',
    revertInvoicePaymentMark: 'Poista maksumerkintä',
    updatingInvoicePayment: 'Päivitetään maksutilaa...',
    subject: 'Aihe',
    subjectFallback: 'Nimetön laskuluonnos',
    subjectPlaceholder: 'Laskutuksen aihe',
    total: 'Yhteensä',
    unitBatch: 'erä',
    unitDay: 'pv',
    unitHour: 'h',
    unitKilometre: 'km',
    unitPackage: 'pak',
    unitPiece: 'kpl',
    unitCustom: 'Oma yksikkö',
    vatAmount: 'Vero',
    vatTotal: 'ALV',
    vatBreakdown: 'ALV-erittely',
    taxTreatment: 'Verokäsittely',
    taxTreatmentNormalVat: 'Normaali arvonlisävero',
    taxTreatmentReverseChargeConstruction:
      'Rakennusalan käännetty verovelvollisuus',
    taxLegalBasis: 'Veroperuste',
    validationPerformanceDate: 'Anna kelvollinen suorituspäivä.',
    validationPerformancePeriodEnd:
      'Anna kelvollinen laskutusjakson päättymispäivä.',
    validationPerformancePeriodOrder:
      'Laskutusjakson päättymispäivä ei saa olla ennen alkamispäivää.',
    validationPerformancePeriodStart:
      'Anna kelvollinen laskutusjakson alkamispäivä.',
    vatRate: 'ALV',
    validateForm: 'Tarkista tiedot',
    validationCustomerRequired: 'Valitse laskutettava asiakas.',
    validationDateInvalid: 'Syötä päiväys muodossa vvvv-kk-pp.',
    validationDeliveryAddressText:
      'Toimitus- tai kohdetieto saa olla enintään 500 merkkiä.',
    validationDescriptionRequired: 'Kirjoita riville nimike.',
    validationDueDateBeforeInvoiceDate:
      'Eräpäivä ei voi olla ennen laskun päiväystä.',
    validationLatePaymentInterest:
      'Anna viivästyskorko väliltä 0–100 %, esimerkiksi 9,50.',
    validationDueDateRequired: 'Syötä eräpäivä.',
    validationFixedDiscountInvalid:
      'Syötä euromääräinen alennus nollana tai positiivisena arvona.',
    validationInvoiceDateRequired: 'Syötä laskun päiväys.',
    validationPaymentTerm:
      'Syötä maksuehto kokonaisina päivinä, vähintään 0.',
    validationPercentageDiscountInvalid:
      'Syötä prosenttialennus väliltä 0–100.',
    validationQuantityInvalid:
      'Syötä määrä enintään kahdella desimaalilla.',
    validationQuantityPositive: 'Määrän pitää olla suurempi kuin 0.',
    validationReminderPeriod:
      'Syötä huomautusaika kokonaisina päivinä väliltä 0–365.',
    validationSummary: 'Tarkista lomakkeen merkityt kohdat.',
    validationSuccess:
      'Tiedot ovat valmiit luonnoksen tallennusta varten.',
    validationUnitInvalid:
      'Syötä yksikkö 1–8 merkillä. Sallitut merkit ovat kirjaimet, numerot, piste ja väliviiva.',
    validationUnitPriceInvalid:
      'Syötä yksikköhinta nollana tai positiivisena euromääränä.',
  },
  apiErrors: {
    'API request failed.': 'API-pyyntö epäonnistui.',
    'Customer business id must be 200 characters or less.':
      'Y-tunnus saa olla enintään 200 merkkiä.',
    'Customer city must be 200 characters or less.':
      'Kaupunki saa olla enintään 200 merkkiä.',
    'Customer comment must be 1000 characters or less.':
      'Kommentti saa olla enintään 1000 merkkiä.',
    'Customer email must be 200 characters or less.':
      'Sähköposti saa olla enintään 200 merkkiä.',
    'Customer hourly rate cannot be negative.':
      'Asiakaskohtainen tuntihinta ei voi olla negatiivinen.',
    'Customer hourly rate must be whole cents.':
      'Asiakaskohtainen tuntihinta pitää antaa sentin tarkkuudella.',
    'Customer name is required.': 'Asiakkaan nimi on pakollinen.',
    'Customer name must be 200 characters or less.':
      'Asiakkaan nimi saa olla enintään 200 merkkiä.',
    'Customer number is required.': 'Asiakasnumero on pakollinen.',
    'Customer number already exists.': 'Asiakasnumero on jo käytössä.',
    'Customer number range is exhausted.':
      'Automaattisen asiakasnumeroinnin enimmäispituus on saavutettu. Anna vapaa asiakasnumero käsin.',
    'Referenced property manager type cannot be changed.':
      'Isännöitsijätoimiston tyyppiä ei voi muuttaa, koska siihen on liitetty taloyhtiöitä. Vaihda tai poista ensin taloyhtiöiden isännöitsijäsuhteet.',
    'Customer number mode is invalid.': 'Asiakasnumeron valintatapa on virheellinen.',
    'Customer number must be 50 characters or less.':
      'Asiakasnumero saa olla enintään 50 merkkiä.',
    'Customer cannot manage itself.': 'Asiakas ei voi toimia omana isännöitsijänään.',
    'Customer not found.': 'Asiakasta ei löytynyt.',
    'Managed by customer id must be 200 characters or less.':
      'Isännöitsijätoimiston tunniste saa olla enintään 200 merkkiä.',
    'Managed by customer must be a property manager.':
      'Valitun asiakkaan pitää olla isännöitsijätoimisto.',
    'Customer phone must be 200 characters or less.':
      'Puhelinnumero saa olla enintään 200 merkkiä.',
    'Customer postal code must be 200 characters or less.':
      'Postinumero saa olla enintään 200 merkkiä.',
    'Customer status is invalid.': 'Asiakkaan tila on virheellinen.',
    'Customer street address must be 200 characters or less.':
      'Katuosoite saa olla enintään 200 merkkiä.',
    'Customer type is invalid.': 'Asiakastyyppi on virheellinen.',
    'Invalid customer response.': 'Asiakastietojen vastaus oli virheellinen.',
    'Invalid customers response.': 'Asiakaslistan vastaus oli virheellinen.',
    'Company business id must be 200 characters or less.':
      'Y-tunnus saa olla enintään 200 merkkiä.',
    'Company city must be 200 characters or less.':
      'Kaupunki saa olla enintään 200 merkkiä.',
    'Company email must be 200 characters or less.':
      'Sähköposti saa olla enintään 200 merkkiä.',
    'Company name must be 200 characters or less.':
      'Yrityksen nimi saa olla enintään 200 merkkiä.',
    'Company phone must be 200 characters or less.':
      'Puhelinnumero saa olla enintään 200 merkkiä.',
    'Company postal code must be 200 characters or less.':
      'Postinumero saa olla enintään 200 merkkiä.',
    'Company street address must be 200 characters or less.':
      'Katuosoite saa olla enintään 200 merkkiä.',
    'Default hourly rate cannot be negative.':
      'Oletustuntihinta ei voi olla negatiivinen.',
    'Default hourly rate must be whole cents.':
      'Oletustuntihinta pitää antaa sentin tarkkuudella.',
    'Hourly rate shortcut must be 50 characters or less.':
      'Tuntityön pikavalinta saa olla enintään 50 merkkiä.',
    'Hourly rate shortcut must be a single line.':
      'Tuntityön pikavalinnan pitää olla yhdellä rivillä.',
    'IBAN is invalid.': 'IBAN-tilinumero ei ole kelvollinen.',
    'BIC is invalid.': 'BIC-koodi ei ole kelvollinen.',
    'Bank name must be 200 characters or less.':
      'Pankin nimi saa olla enintään 200 merkkiä.',
    'Invalid company settings body.': 'Oman yrityksen pyyntö oli virheellinen.',
    'Invalid company settings response.':
      'Oman yrityksen tietojen vastaus oli virheellinen.',
    'Invalid company email secret body.':
      'SMTP-salasanan pyyntö oli virheellinen.',
    'Invalid company email secret response.':
      'SMTP-salasanan tilan vastaus oli virheellinen.',
    'Email secret is required.': 'Anna SMTP-salasana.',
    'Email secret must be text.': 'SMTP-salasanan pitää olla tekstiä.',
    'Email secret must be 1024 characters or less.':
      'SMTP-salasana saa olla enintään 1024 merkkiä.',
    'Email secret contains an unsupported null character.':
      'SMTP-salasana sisältää merkin, jota ei tueta.',
    'Email secret storage is unavailable.':
      'Turvallinen SMTP-salasanan säilytys ei ole käytettävissä.',
    'Invalid JSON body.': 'Pyyntö oli virheellinen.',
    'Invalid JSON response.': 'Palvelimen vastaus oli virheellinen.',
    'Invalid invoice draft response.':
      'Laskuluonnoksen vastaus oli virheellinen.',
    'Invalid approved invoice response.':
      'Hyväksytyn laskun vastaus oli virheellinen.',
    'Invalid invoice numbering settings response.':
      'Laskunumeroinnin asetusten vastaus oli virheellinen.',
    'Invalid invoice payment settings body.':
      'Maksuehtoasetusten pyyntö oli virheellinen.',
    'Invalid invoice payment settings response.':
      'Maksuehtoasetusten vastaus oli virheellinen.',
    'Invalid invoice VAT rates body.':
      'ALV-kantojen pyyntö oli virheellinen.',
    'Invalid invoice VAT rates response.':
      'ALV-kantojen vastaus oli virheellinen.',
    'Invoice VAT rates body is too large.':
      'ALV-kantojen pyyntö on liian suuri.',
    'Invoice VAT rates must contain between 1 and 20 items.':
      'ALV-kantoja pitää olla 1–20.',
    'Invoice VAT rates must be unique.':
      'Jokainen ALV-kanta saa esiintyä listalla vain kerran.',
    'Invoice VAT rates must have exactly one default.':
      'Valitse yksi ALV-oletuskanta.',
    'Default invoice VAT rate must be active.':
      'ALV-oletuskannan pitää olla aktiivinen.',
    'Invoice VAT rate label is invalid.':
      'ALV-kannan nimi on virheellinen.',
    'Invoice payment settings body is too large.':
      'Maksuehtoasetusten pyyntö on liian suuri.',
    'Invoice numbering settings were not found.':
      'Laskunumerointi puuttuu. Tallenna laskunumeroinnin asetukset Oma yritys -näkymässä ennen laskun hyväksymistä.',
    'Active invoice numbering settings were not found.':
      'Laskunumerointi puuttuu. Tallenna laskunumeroinnin asetukset Oma yritys -näkymässä ennen laskun hyväksymistä.',
    'Default late payment interest must be between 0 and 10000.':
      'Anna viivästyskorko väliltä 0–100 %, esimerkiksi 9,50.',
    'Late payment interest must be a non-negative safe integer within the supported range.':
      'Anna viivästyskorko väliltä 0–100 %, esimerkiksi 9,50.',
    'Default late payment interest must be a safe integer.':
      'Viivästyskorko oli virheellinen.',
    'Default reminder period days must be between 0 and 365.':
      'Huomautusajan pitää olla välillä 0-365 päivää.',
    'Default reminder period days must be a safe integer.':
      'Huomautusaika oli virheellinen.',
    'Invoice numbering settings cannot be changed after numbering has been used.':
      'Numerointia on jo käytetty. Asetuksia ei voi muuttaa normaalisti.',
    'Invoice draft not found.': 'Laskuluonnosta ei löytynyt.',
    'Approved invoice was not found.': 'Hyväksyttyä laskua ei löytynyt.',
  },
} as const;

export function getFinnishApiErrorMessage(message: string, fallbackMessage = message): string {
  return Object.hasOwn(uiText.apiErrors, message)
    ? uiText.apiErrors[message as keyof typeof uiText.apiErrors]
    : fallbackMessage;
}
