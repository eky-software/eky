# Desktopin pilvikirjautuminen ja istunto

**Kirjautumiskulku ja istunnon elinkaari hyväksytty kohdassa 2
17.11.2026. Ei toteutusta.**
Google-kirjautuminen, laitteella säilyvä Firebase-istunto ja suljettu
rekisteröityminen on hyväksytty [pilvisopimuksessa](cloud-relay.md).
Tämä dokumentti omistaa desktop-kokeen kulun ja istunnon elinkaaren
hyväksytyn suunnitelman. Omistaja hyväksyi 30.11.2026 desktopin Google ID-tokenin
varmennukseen lukitun `google-auth-library`-version 11.3.4. [Desktopin suojausrajaus](app-check.md#desktopin-hyväksytty-ensiversio)
on hyväksytty 17.11.2026: oma laitetodiste jää myöhemmäksi, toimiston
raporttiluku ei vaadi App Checkiä. Kirjautumiskulun ja palveluasetusten
yhteensopivuutta ei ole vielä kokeiltu.

Noudata [identiteettivaiheen porttia](../../product/user-roles.md#pysyvä-readiness-gate),
[paikallista trust-sopimusta](../local-runtime-trust-and-authorization-plan.md)
ja [ADR-0007:ää](../../decisions/ADR-0007-local-desktop-shell-and-session-bootstrap.md).
Kirjastovalinta koskee Windows-pilottia. Pilviasetusten muuttamiseen tarvitaan oma hyväksyntä.

## Ehdotettu kirjautumiskulku

1. Käyttäjä valitsee desktopissa **Kirjaudu Googlella**.
   Renderer kutsuu vain nimettyä, validoitua main-kyvykkyyttä.
   Main muodostaa yhden kirjautumisyrityksen, joka sidotaan aktiiviseen
   työtilaruntimeen. Renderer ei toimita OAuth-URL:ia, client ID:tä,
   paluuosoitetta, tokenia tai yritysoikeutta.
2. Main muodostaa kryptografisesti satunnaiset state-, OIDC nonce- ja
   PKCE-verifier-arvot. PKCE käyttää S256:ta. Sovitin varaa vain
   loopback-osoitteessa OS:n antaman vapaan portin ennen selaimen avaamista.
   Ehdotettu paluu on `http://127.0.0.1:<portti>/oauth/callback`.
3. Main avaa kiinteistä hyväksytyistä asetuksista muodostetun Google-
   kirjautumisosoitteen järjestelmäselaimeen. Käytetään Desktop app
   -OAuth-asiakasta ja ensikokeessa vain `openid email` -scopeja.
   Google API -oikeuksia tai Googlen offline-/refresh-oikeutta ei tarvita
   työraporttien lukemiseen. Googlen salasanaa ei käsitellä EKYssä.
4. Selain palauttaa lyhytikäisen authorization code -arvon mainin
   tilapäiselle kuuntelijalle. Main tarkistaa odotetun metodin, hostin,
   portin, polun, yksikäsitteiset ja rajatut parametrit, state-arvon,
   voimassa olevan kirjautumisyrityksen ja työtilan elinkaaren. Ulkopuolinen tai
   uusittu callback ei voi käynnistää uutta tokeninvaihtoa.
5. Main vaihtaa koodin Googlen kiinteässä HTTPS-tokenpalvelussa oman
   PKCE-verifierin avulla. Mainin identiteettisovitin kutsuu `verifyIdToken`-metodia odotetulla
   Desktop OAuth -asiakastunnisteella. Kirjasto tarkistaa allekirjoituksen,
   myöntäjän, vastaanottajan ja voimassaolon. Sovitin vertaa lisäksi
   nonce-arvoa saman kirjautumisyrityksen arvoon ennen Firebase-vaihtoa.
   Kirjaston virhe palautetaan suljettuna virhekoodina, jotta tokenin sisältö pysyy poissa lokeista.
6. Auth-sovitin vaihtaa Google ID-tokenin Firebase-istunnoksi
   `accounts:signInWithIdp`-rajapinnassa. Google credential kulkee
   URL-koodatussa `postBody`-kentässä, provider on `google.com` ja
   `returnSecureToken` on true. ID- ja refresh-tokenit eivät kulje
   selaimen URL:ssa tai rendererissä.
7. Vahvistetaan odotettu Firebase-projekti, UID, aktiivinen jäsenyys,
   toimiston raporttilukuoikeus ja ennalta hyväksytty sidonta paikalliseen
   työtilaan. Vasta tämän jälkeen pilviyhteys esitetään käyttökelpoisena.
   Jäsenyyden ja sidonnan vahvistavan rajatun operaation tarkka sopimus
   kuuluu identiteettivaiheeseen. Sähköpostin tai yritysnimen samanlaisuus
   ei luo sidontaa.
8. Main säilyttää Firebase refresh tokenin suojattuna ja ID-tokenin
   yksityisessä muistissa. Callback-kuuntelija ja kirjautumisyrityksen kertakäyttöiset
   tiedot suljetaan onnistumisessa, perumisessa ja aikakatkaisussa.
   Google-krediittejä ei säilytetä myöhempiin raporttihakuihin.

Google dokumentoi native-koodikulun, S256-PKCE:n ja loopback-paluun.
[Google Desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app) ·
[Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)

Callback-kuuntelija on kirjautumisen erillinen lyhytikäinen vastaanotin,
ei EKYn business-backendin julkinen reitti. Se ei tarjoa tiedostoja,
yleistä proxya tai pilvitokeneita eikä kuuntele lähiverkossa.
Authorization code -paluu on PKCE:llä suojattu kertakäyttöinen OAuth-vaihe;
paikallista runtime-sessionia, Firebase ID-tokenia tai refresh tokenia
ei sijoiteta URL:iin. Paluusivu sisältää vain kiinteän turvallisen viestin,
ei ulkoisia resursseja tai syötteen heijastusta. Pyyntöjä ei raakalogiteta.
PKCE ei suojaa täysin murrettua käyttöjärjestelmätiliä.

OAuthin sallittu selaimen redirect erotetaan token- ja raporttipyynnöistä:
jälkimmäiset käyttävät tarkkoja HTTPS-kohteita eivätkä seuraa
tarkistamattomia uudelleenohjauksia. Kaikilla vaiheilla on rajattu
koko, aika ja elinkaari; tarkat rajat lukitaan kokeen sopimuksessa.

## Firebase-vaihdon todentaminen

Firebase/Identity Platform dokumentoi Google ID-tokenin manuaalisen
vaihdon ID- ja refresh-tokeniksi. Sen `requestUri` on credential-vaihdon
kenttä; dokumentoitu `http://localhost`-arvo ei ole sama asia kuin
Googlen todellinen loopback-callback eikä lupa laajentaa tuotannon
Authorized Domains- tai CORS-asetuksia.
[signInWithIdp](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/signInWithIdp)

Google-providerin palveluasetusten Web Client ID ja Web Secret
erotetaan desktopin julkisesta OAuth client ID:stä.
Identity Platform dokumentoi ulkoisten client ID:iden sallimisen,
ja Firebase dokumentoi provider-asetusten hallinnan saman API:n kautta.
Nämä ovat kokeen lähtökohtia: valitun Desktop app -clientin todellinen
audience, mahdollinen azp, Firebase-projektin tuotetaso ja sallintatapa
todennetaan ennen ratkaisun lukitsemista. Tuotetason päivitystä ei
oleteta automaattisesti tarpeelliseksi tai hyväksytyksi.
[Google-providerin asetukset](https://docs.cloud.google.com/identity-platform/docs/web/google#configure_google_as_a_provider) ·
[Firebase-providerien hallinta](https://firebase.google.com/docs/auth/configure-oauth-rest-api)

Desktopiin ei toimiteta Web Client Secretia, Admin SDK:n palveluavainta
tai muuta kaikkien asennusten yhteistä salaisuutta.
Googlen koodinvaihto vaati pilotin Desktop app -asiakkaan `client_secret`-arvon.
Omistaja valitsee tämän asiakkaan JSON-tiedoston kerran Windows-pilotin
käyttöönotossa. Toiminto on **Oma yritys → Työraporttien Google-kirjautuminen →
Valitse Desktop OAuth -asiakkaan JSON-tiedosto**. Peruutus säilyttää asetuksen.
Main vertaa tiedoston asiakastunnistetta pilotille
vahvistettuun tunnisteeseen ja säilyttää koodinvaihdossa tarvittavan arvon
Windows-käyttäjän suojaamassa tallennuksessa. Jos suojaus ei ole käytettävissä,
käyttöönotto keskeytyy. Käyttäjä valitsee olemassa olevan tiedoston paikallisesti.
Asentaja, yritysvarmistus ja lokit eivät sisällä sen arvoa.
Omistajan ja työtilan vahvistus tarvitaan edelleen yritysparin valintaan.

Kokeessa käytetään erillistä testiympäristöä ja hyväksyttyjä testitilejä.
Ennakkoliitetty Google-identiteetti sekä Firebase UID vahvistetaan
ylläpidon hallitsemassa menettelyssä. Pelkkää saman sähköpostin
Auth-tiliä ei oleteta valmiiksi Google-linkitykseksi.
Suljettu rekisteröityminen testataan myös suoralla Auth-pyynnöllä;
Functionsien jäsenyyssuoja tarvitaan lisäksi.
Googlen OAuth-testikäyttäjälista ei korvaa EKYn rekisteröinnin sulkua.
[Firebase-käyttäjien itsepalvelu](https://firebase.google.com/docs/auth/users#user_self-service) ·
[Admin SDK:n provider-linkitys](https://firebase.google.com/docs/reference/admin/node/firebase-admin.auth.updaterequest#updaterequestprovidertolink) ·
[Googlen OAuth-julkaisutila](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)

## Istunnon omistajuus ja elinkaari

Mainin identiteettisovitin omistaa tokenien hankinnan, uusimisen ja
poiston. Work Reports saa vain rajatun valtuutetun pilvilukukyvyn.
Nykyinen local-owner ja paikallinen runtime-session säilyvät erillisinä:
pilvikirjautuminen ei myönnä paikallisia oikeuksia eikä vaihda
SQLite-yritystä.

Pysyvä Firebase refresh token suojataan mainin safeStorage-rajalla
ilman plaintext-fallbackia. Sidonta sisältää vahvistetun projektin,
UID:n, pilviyrityksen ja paikallisen työtilan. Tallennuksen sijainti ja
namespace johdetaan nykyisestä luotetusta runtimesta, eivät syötetekstistä.
Token ei kuulu SQLiteen, preloadiin, renderer-storageen, URL:iin,
komentoriviin, lokiin tai business-backupiin.

Paikallisesti tallennetut raportit säilyvät kaikissa pilvikäytön estotilanteissa. Käyttäjän seuraava toimi määräytyy [palvelimen varmistamasta syystä](cloud-access-and-limits.md#istunnon-elinkaari-ja-virheet).

| Tilanne | Toiminta |
| --- | --- |
| Tavallinen käynnistys | Paikallinen työtila avautuu nykyisillä säännöillä. Pilvitunniste luetaan suojatusti; pilven käyttökelpoisuus tarkistetaan ennen hakua. Selainta ei avata automaattisesti. |
| ID-token vanhenee | Yksi yhteinen uusinta samalle istunnolle; rinnakkaiset pyynnöt odottavat samaa tulosta. Uusi Firebase refresh token tallennetaan tarvittaessa atomisesti. |
| Verkkokatko tai tilapäinen palveluhäiriö | Pilvihaku odottaa tai näyttää turvallisen virheen. Suojattua istuntoa ja paikallisia raportteja ei poisteta eikä käyttäjää ohjata jatkuvasti kirjautumaan. |
| Istunto peruttu (`session_revoked`) | Pysäytä pilvihaku ja pyydä kirjautumaan uudelleen. Vanhaa istuntoa ei uusita. |
| Auth-tili deaktivoitu (`user_disabled`) tai poistettu (`user_unavailable`) | Pysäytä pilvihaku. Näytä ”Tili ei ole käytettävissä. Ota yhteys ylläpitäjään.” Estä automaattinen uusinta. |
| Jäsenyys tai raporttilukuoikeus poistettu | Pilviluku estyy. Tunnuksen uusiminen ei kierrä estoa; käyttöliittymä erottaa oikeuspuutteen kirjautumisvirheestä. |
| Työtilan vaihto tai uloskirjautuminen | Vanhan yrityksen, haun ja uusinnan tulokset mitätöidään ennen uuden tilan käyttöönottoa. Myöhäinen vastaus ei saa palauttaa poistettua istuntoa. |
| Kirjaudu ulos pilvestä | Tämän laitekohtaisen sidonnan pysyvä tunniste poistetaan turvallisesti ja muistissa olevat tokenit hylätään. Poiston epäonnistumista ei näytetä onnistuneena uloskirjautumisena. |
| Laite katoaa | Ylläpitäjä estää tarvittaessa jäsenyyden ja peruu Firebase UID:n istunnot. Palvelinperuminen voi vaikuttaa käyttäjän kaikkiin laitteisiin; se ei etäpoista paikallista raporttidataa. |
| Business-backup palautetaan | Tokenia ei palauteta backupista. Nykyistä laitekohtaista sidontaa ei oteta käyttöön ennen työtila- ja yritysvastaavuuden tarkistamista. |

Firebase Secure Token -vastaus voi sisältää aiemman tai uuden refresh
tokenin. Vastauksen projekti ja UID sekä edelleen voimassa oleva
työtilaruntime tarkistetaan ennen suojatun tilan päivittämistä.
JWT:n dekoodaus ei ole palvelimen oikeustarkistuksen korvike.
[Firebase-istunnon uusiminen](https://firebase.google.com/docs/reference/rest/auth#section-refresh-token)

Palvelin tarkistaa [perumisen ja jäsenyyden hyväksytyn sopimuksen](cloud-access-and-limits.md#jokaisen-pilvipyynnön-tarkistus)
mukaan. Paikallinen uloskirjautuminen, UID:n istuntojen peruminen ja
yritysjäsenyyden poistaminen ovat erillisiä toimia.
Jo hyväksyttyä committia ei peruta jälkikäteen, eikä verkoton laite
voi havaita palvelimella tehtyä perumista ennen yhteyttä.
[Firebase-istuntojen hallinta](https://firebase.google.com/docs/auth/admin/manage-sessions)

## Koneavaimen paikallinen tarkistus Windows-pilotissa

Yksityisessä koonnissa EKY tuntee etukäteen hyväksytyn Windows-käyttäjän
julkisen avaimen ja pakettiin kuuluvan natiivimoduulin SHA-256-tiivisteen.
EKY käynnistää allekirjoitusta varten lyhytikäisen Electron-prosessin.
Windowsin Platform Crypto Provider käyttää TPM:ssä olevaa allekirjoitusavainta.
Läppärin tunnisteen tarkistuksessa EKY pyytää uuden paikallisen haasteen
allekirjoituksen ja tarkistaa sen hyväksytyllä julkisella avaimella.

Asennuskokeessa tarkistetaan toimitetun MSI:n ja asennetun sovellusarkiston
vastaavuus. Samassa hyväksytyssä työtilassa tehdään paikallinen avainkoe
kahdella erillisellä EKY-käynnistyksellä. Pilvihaun valtuuden avaaminen
päätetään erikseen tämän kokeen tuloksen perusteella.

## Kokeen hyväksymisehdot ja avoimet päätökset

Rajattu koe saa oman toteutusluvan ja soveltuvat riippuvuuspäätökset.
Se todistaa synteettisellä aineistolla vähintään:

- sallitun Desktop app -clientin Google → Firebase-vaihdon ja väärän
  clientin/audiencen torjunnan; oikean projektin ja esiliitetyn UID:n
- suljetun rekisteröitymisen sekä hyväksymättömän UID:n, väärän
  yrityksen, työntekijän toimistokutsun ja toimiston kirjoituksen estot
- väärän, uusitun ja vanhentuneen callbackin sekä työtilan vaihdon
  jälkeen saapuvan vastauksen eston
- restartin, verkkokatkon, tokenin uusinnan ja oikeuden poiston
- perutun istunnon kirjautumiskehotuksen sekä deaktivoidun ja poistetun tilin ylläpito-ohjauksen ilman automaattista uusintaa. Jokaisessa tapauksessa paikalliset raportit voi avata
- safeStorage-häiriön, poiston epäonnistumisen ja myöhäisen uusinnan;
  tokenien puuttumisen rendereristä, lokeista ja business-backupista
- hyväksytyn [toimiston lukurajauksen](app-check.md#desktopin-hyväksytty-ensiversio)
  sekä Authentication-tuotteen asetusten yhteensopivuuden ensimmäisessä
  kirjautumisessa ja tokenin uusinnassa; Androidin App Check säilyy
- paketoidun Windows-sovelluksen callbackin, elinkaaren ja salaisuussuojan
  toiminnan EKYn nykyisten todentamisporttien mukaan.

[Hyväksytty pilven pääsysopimus](cloud-access-and-limits.md)
tarkentaa ensisidonnan hyväksynnän, oikeuden elinkaaren, virheluokat ja
kirjautumisen aikarajat. Valitun kirjaston varmennus ja virhepolut todennetaan ensin synteettisillä tunnisteilla. Käynnissä olevan haun [pysäytysraja](reception.md#perumisen-ja-aikarajan-tarkennus)
on hyväksytty; sen kytkentä istunnon ja runtimen elinkaareen on todennettava.
Pelkkä Googlen kirjautumissivun avautuminen tai emulaattorin läpäisy
ei todista näitä. Jos valittu vaihtokulku ei toimi ilman yhteistä
salaisuutta tai turvarajan avaamista, koe pysähtyy kyseiseen kohtaan;
uutta välityspalvelua tai Auth-tapaa ei oteta hiljaisesti käyttöön.
