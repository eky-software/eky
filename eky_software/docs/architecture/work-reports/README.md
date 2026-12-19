# Työraportit, pilvivälitys ja Android

## Jatka tästä

**0.4.5:n laskutuspäivitys.** Tarkista päivityksessä yritysten, laskujen ja paikallisten työraporttien säilyminen. Oletuspaketissa ei ole toimiston pilottiprofiilia eikä laiteavaimen sidontaa. Google-tilille kirjautuminen ei rekisteröi laitetta. Katso [koneavaimen tarkistus](desktop-cloud-session.md#koneavaimen-paikallinen-tarkistus-windows-pilotissa) ja [laskutuksen käyttöohje](../../product/local-desktop-user-guide.md).

**0.4.4:n Windows-pilotin valmistelu.** Työpöydän paikallinen pyyntövälitys valvoo kokorajaa jo lukemisen aikana. Yritysasetusten vastaukset kieltävät välimuistitallennuksen. Tarkista yksityisen 0.4.3 → 0.4.4 -päivityksen yhteydessä yritystietojen säilyminen, vastaanottava työtila ja rekisteröity laiteavain.

**0.4.3:n Windows-pilotissa** toimistohaun molemmat pyynnöt vaativat rekisteröidyn laitteen allekirjoituksen. Koeta uusi paketti ensin paikallisesti ja varmista vastaanottava työtila ennen pilvihaun avaamista. Laitteen julkinen avain sidotaan yksityiseen pakettiin. Yleinen CI-asennin käyttää oletusprofiilia.

**8.12.2026 · Seuraava Windows-pilotti on 0.4.1.** Samsungin Wi-Fi-lähetys ja haku vahvistettuun Windows-työtilaan onnistuivat 0.4.0:ssa. Uusintahaku säilytti toimiston tuntikorjauksen. Tabletin oman mobiilidatan koe odottaa dataliittymää.

0.4.1 kokoaa raporttihaun virhediagnostiikan, raporttitunnisteen, työpäivän kalenterin ja PDF:n tallennuksen oletuskansion. Ennen toimitusta sama paikallinen MSI testataan päivittämällä 0.4.0 erillisessä Windows-ympäristössä. Vertailu kattaa kahden yrityksen asiakkaat, laskut, arkiston ja työraportit uudelleenkäynnistyksen jälkeen. Pilottiin sidottu pilviyritys ja käyttäjän vahvistama työtila rajaavat raporttihaun. Oikean yrityksen käyttöönotto päätetään erikseen.

### 0.4.0-pilotin lähtötilanne

**30.11.2026 · Seuraava yhteiskoe on Samsungilta Wi-Fi-yhteydellä lähetetyn kylppäriraportin haku vahvistettuun Windows-työtilaan.** Tabletin kuittaus ja Firestoren alkuperäinen täsmäsivät (4 h, 8 h ja 8 h, yhteensä 20 h). Windowsin paikalliskokeessa työtilan vaihto kesken sivuhaun esti kirjoituksen vanhaan kantaan. Kahdesta hausta oikeaan kantaan jäi yksi alkuperäinen. Windowsin paikalliskokeessa hakuluvan poisto kesken sivupyynnön antoi 403:n ja aiempi alkuperäinen säilyi. Toimistotilin aktiivinen jäsenyys ja ainoa oikeus `readCompany` tarkistettiin pilvestä uudelleen. Windowsin **Hae raportit** ‑painikkeen koe läpäisi synteettisellä kirjautumisella ja pilvisivulla. Kaksi hakua toi yhden raportin. Electronin uudelleenkäynnistyksessä työntekijän 8 h / 20 h ja toimiston 7,25 h / 19,25 h säilyivät. Yritysparin vahvistusfunktio on julkaistu yksityisenä. Tunnukseton kutsu estyi pilven oikeustarkistuksessa (403). Vahvistuspyyntöjen ajastus ja siivouksen häiriövalvonta odottavat käyttöönottoa. Vastaanottavan palvelinkirjaston paikallinen päivityskoe läpäisi työntekijän ja toimiston kutsut. Ennen pysyvää päivitystä ratkaistaan CloudEventsin jäljellä oleva uuid-riippuvuushavainto. Seuraavaksi tarvitaan omistajan aito Google-vahvistus sekä Samsungin pilviraportin haku samaan paikalliseen työtilaan. Fyysisen laitteen lähetyskatkos ja tabletin oma mobiilidata odottavat laitekoetta.

| Vaihe | Vastuu | Milloin vaihe on valmis |
| --- | --- | --- |
| 1. Androidin lähetysjono | Mobile kotlin | Virtuaalitabletilla aiemmin vahvistettu käyttäjä avasi oman luonnoksensa ilman verkkoa myös prosessin sulkemisen jälkeen. Lähetysoikeudella luonnos lukittui kerran paikalliseen [Room-jonoon](android-delivery.md). Pelkkä lukuoikeus salli luonnoksen avauksen. Pilvilähetykseen tarvitaan verkkovahvistus; ennen sitä sovellus ei tehnyt oikeuskyselyä eikä lähetyspyyntöä. Katkon jälkeinen uusinta käyttää samoja tavuja ja tunnistetta. **Vastaanotettu pilveen** näkyy kuittauksen Room-tallennuksen jälkeen. Paikallinen koe toisti viimeisen luonnosmuutoksen katoamisen, kun saman tilin oikeudet vahvistettiin kesken tallennuksen. Korjattuna sama raportti säilytti myös viimeisen muokkauksen Roomissa. Koonti on allekirjoitettu samalla EKYn varmenteella kuin tabletin Wi-Fi-pilotti. Samsungin USB-päivityksen jälkeen omistaja näki saman luonnoksen molemmat kirjaukset. Wi-Fi-katkossa avoimen luonnoksen näkyvä sisältö säilyi. Yhteyden palauduttua sama istunto sai uuden App Check -todisteen. |
| 2. Samsungin Wi-Fi- ja mobiilidatakokeet | Koordinoija | Yksityinen julkaisu on tarkistettu. Omistaja hyväksyi tunnin lukuoikeudet sekä lähetyspalvelun julkisen kutsuoikeuden Wi-Fi-kokeen ajaksi. Kutsuoikeus poistetaan myös kokeen keskeytyessä. Kirjoitusrooli on luotu. Molempien ajotilien tietokantaan ja samaan tuntiin rajatut kirjoitusoikeudet on tarkistettu. Samsungin yritysoikeuskysely palautti HTTP 200. Ensimmäinen lähetys tuotti tarkistetun alkuperäisen ja toistomerkinnän. Lähetyspalvelun julkinen kutsuoikeus poistettiin ja tunnukseton pyyntö estyi jälleen ennen funktiota. Laitekatkon jälkeinen uusinta varmennetaan erikseen. |
| 3. Toimiston vastaanotto | EKY ja koordinoija | Paikallisessa relekokeessa jokainen sivu tarkisti yrityksen ja toimisto-oikeuden. Toimiston yksityisen lukufunktion määrittely ja sivutunnisteiden avainkierto läpäisivät paikalliset testit. Toimiston ajotili, ensimmäinen sivutusavain ja ajotilin avainkohtainen lukuoikeus on tarkistettu. Lukufunktio on julkaistu yksityisenä ja tunnukseton pyyntö estyi molemmista palveluosoitteista. Varmennetun toimistotilin aktiivinen jäsenyys pilottiyrityksessä on luotu ja luettu takaisin ainoalla oikeudella `readCompany`. Funktion tarvitsemat tietokantaoikeudet odottavat erillistä hyväksyntää. Desktopin käynnistys- ja palautusregressiot läpäisivät. Paikallisessa SQLite-kokeessa kaksi hakua tuotti yhden alkuperäisen. Molempien paikallisten oikeuksien vaatimus ja peruutus kesken haun on testattu SQLite-kokeessa. Omistaja hyväksyi erillisen työtilakohtaisen hakuluvan. Windowsin Electronin ja backendin paikallinen koe vahvisti kahden haun tuottavan yhden alkuperäisen sekä estävän keskeneräisen tuonnin työtilan vaihtuessa. Työtilakohtaisen hakuluvan tallennus ja peruutus on testattu paikallisesti. Uudemmassa backendin kokeessa puuttuva katseluoikeus esti pilvipyynnön, ja luvan poisto haun aikana esti tuonnin. Windowsissa hakuluvan peruminen kesken synteettisen sivuhaun esti tuonnin. Omistajan kertavahvistus läpäisi 21 paikallista koetta synteettisillä tunnisteilla. Windows-pilotin koontiin kiinnitetty julkinen Desktop Client ID täsmää omistajan Google Cloudista toimittamaan tunnisteeseen. Varsinainen Google-kirjautuminen ja yritysparin tallennus samasta Windows-näkymästä odottavat yhteiskoetta. Omistaja vahvistaa [vastaanottavan työtilan ja pilviyrityksen parin](cloud-access-and-limits.md#desktopin-yrityssidonta) käyttöönotossa. Toimisto hakee raportin kahdesti tästä työtilasta. Listassa on yksi alkuperäinen, ja haku toisesta työtilasta estyy. Desktopin uudelleenkäynnistyksen jälkeen työntekijän päivän tunnit ovat 8 h ja yhteensä 20 h, toimiston työversiossa 7,25 h ja yhteensä 19,25 h. |

**Windows-pilotin tavoite on `0.4.0`, kanava `pilot`.** Kehityksessä ajetaan kohde- ja vaikutustestit paikallisesti. Kun työraporttien muutokset ovat samalla testipohjalla, EKY ajaa koko työtilan regressiosarjan, tyyppitarkistukset ja koonnit ennen katselmoitavan haaran PR:ää. Ennen toimitusta vaaditaan normaalit PR- ja main-tarkistukset, riippuvuusturvan tarkistus sekä Windowsin asennus-, päivitys- ja palautuskokeet. Päivityksessä `0.3.2 → 0.4.0` tarkistetaan myös aiempien yritysten ja tietojen säilyminen. Omistajalle toimitetaan hyväksytyssä päivityskokeessa käytetty MSI. [Testauskäytäntö](../../ai/testing-rules.md) · [Versiointi ja pilotin toimitus](../release-versioning-policy.md)

GitHubin Windows-kokeet saavat säilyttää yleisen testiasentimen ajoliitteenä yhden vuorokauden. Samsungin pilviyritys asetetaan yksityisessä koontitiedostossa. Julkisen lähdepuun Android-testit käyttävät synteettistä yritystä. Windowsin toimistoprofiilin sisältävä toimitusasennin rakennetaan paikallisesti ja todennetaan päivityskokeessa. [Samsungin koontiasetukset](../../../apps/mobile/README.md#samsung-pilotin-asetukset) · [Windowsin testiasentimen rajaus](../release-versioning-policy.md#v2n-exact-byte-pilotin-toimitus)

Koordinoija päivittää tämän jatkamiskohdan ja muuttuneen toiminnon oman ohjeen, kun katselmus, testitulos tai omistajan päätös muuttaa seuraavaa vaihetta. Laite- ja ajokohtaiset kuitit säilytetään paikallisessa pilotin ylläpito-ohjeessa.

## Aiemmat työpaketit

[WR-02:n toimeksiannot](wr-02-client-assignments.md) kuvaavat paikallisen toimistomuokkauksen ja Androidin taustalähetyksen sovitun laajuuden.

**WR-01:n tulokset.** [Ensimmäiset toimeksiannot desktopille ja Androidille](first-client-assignments.md)
saivat aloitusluvan 25.11.2026. Androidin paikallinen tarkistuspiste on läpäisty:
työntekijä voi avata ja jatkaa samaa luonnosta verkotta sovellusprosessin sulkemisen jälkeen.
Koe kattoi kolmen päivän raportin, pelkän toimistoviestin ja luonnosten erottelun
työntekijän ja yrityksen mukaan. Desktopin Windows-paketti läpäisi historiallisen
laskuvarmistuksen ja synteettisten työraporttien palautuskokeet.
Desktopin [paikallisen lukuoikeuden](../local-runtime-trust-and-authorization-plan.md#yhteinen-actor-context)
Electron-kokeet läpäisivät. Testissä vahvistetun yrityksen listasta avautuivat
uudelleenkäynnistyksen jälkeen sekä kylppäriraportin että viestiraportin alkuperäiset.
Kahdesta tuonnista jäi yksi alkuperäinen raporttia kohti. Yrityksen vaihto esti sekä
listauksen että avauksen. Oikean pilotin käyttöönottoa varten puuttuu vielä
[ylläpitäjän vahvistaman yrityssidonnan tallennus ja käyttö](cloud-access-and-limits.md#desktopin-yrityssidonta).
Androidin paikallinen jonotus ja emulaattorikuittauksen uusinta on testattu. Fyysisen laitteen
laitesiirtokoe sekä rakennustyökalujen auditointihavaintojen käsittely ennen jaettua CI:tä
tai jakelua ovat avoinna.
Androidin luonnoksen tallennusvirheistä palautuminen on katselmoitu ja verkoton
tablettikoe läpäisty myös korjatulla versiolla. Jonokokeessa viestiraportti säilyi
lukittuna sovelluksen sulkemisen yli. Kylppäriraportin uusinta palautti alkuperäisen
kuittauksen. APK-vertailussa emulaattorin verkkolupa, lukitun raportin testilähetys
ja loopback-poikkeus kuuluivat vain debug-versioon. Tarkistettu allekirjoittamaton
release-koonti on tässä vaiheessa verkoton. [Lähetyssopimuksen](android-delivery.md)
uusintakatselmuksessa hyväksyttiin virheellisten kuittausten uusinta ja kuluneeseen
aikaan perustuvat lähetysvälit. Saman revision kaksoispainallus käyttää yhtä jonoriviä.
Myös vanhan yhteenvedon korjaus on hyväksytty. Jos toinen näkymä ehti lukita
uudemman version, työntekijä voi avata sen myös keskeneräisestä tai liian suuresta
vanhasta yhteenvedosta. Oma sisältö säilyy näkyvissä avaamiseen asti. Ajantasaisen
luonnoksen puuttuvat tiedot ja kokorajan ylitys tuottavat omat virheilmoituksensa.
Yhteiskokeen harjoituksessa toimiston HTTP-testilukija haki Androidin lähettämät
kylppäri- ja viestiraportit emulaattorista kahdesti. Molemmilla hakukerroilla
raporttitunnisteet ja vastaanottoajat täsmäsivät Androidin kuitteihin.

Desktopin paikallinen listaus ja avaus on hyväksytty uusintakatselmuksessa.
Yrityksen vaihdon jälkeen vanha katselukahva hylätään ja uusi kahva tarkistaa valitun yrityksen oikeuden.
Tukipaketin lukijan korjaus on hyväksytty. Kelvollinen työraportin lukuvaroitus
jää paikalliseen lokiin. Viallinen tai tuntematon varoitusrivi merkitsee viennin
puutteelliseksi, ja muut vientiin kuuluvat tapahtumat säilyvät mukana.
Toimiston testilukija on katselmoitu. Simuloiduilla HTTP-vastauksilla todennettiin sivun
kokoraja ja toisen yrityksen sivun hylkäys ennen tallennusta.
Oikealla SQLite-kannalla ja simuloidulla HTTP-vastauksella varmistettiin myös,
että uusintahaku säilyttää molemmat alkuperäiset ja niiden vastaanottoajat.
**Paikallinen [WR-01-yhteiskoe](first-client-assignments.md#kuittaus-ja-yhteiskoe) läpäisi.**
Virtuaalitabletin instrumentointitesti lähetti kolmen päivän kylppäriraportin
ja erillisen viestiraportin sovelluksen Room-jonosta. Prosessin sulun jälkeen
kylppäriraportin uusinta palautti ensimmäisen kuittauksen. Desktopin testilukija
käytti toimistotunnistetta muistissa ja haki saman emulaattorin raportit
kahdesti. Ensimmäinen haku toi kaksi raporttia vahvistettuun työtilaan. Toinen
tunnisti molemmat ja säilytti alkuperäiset, käsittelytilat ja ensituonnin auditit.
Electronin uudelleenkäynnistyksen jälkeen kumpikin alkuperäinen avattiin listasta.
Sisältö, tunniste ja vastaanottoaika täsmäsivät Androidin lähetykseen ja
paikallinen tuontiaika ensimmäiseen tallennukseen.
Molempien toimeksiantojen lähtörevisio on `b893cc905d812c7ca4ed49bcf2db5379537f1b44`.
Se sisältää toimeksiannot, 0.3.2-pohjan sekä releen testatun koodin ja esimerkit.

**Toteutusvalmius.** Kuusi suunnittelukohtaa on hyväksytty. Työraporttien
yhteinen lähtöpohja on desktopin paikallinen pilottiversio **0.3.2**.
[Androidin ja desktopin työnjako](#pilven-jälkeinen-työnjako) kertoo,
mistä kumpikin toteuttaja aloittaa ja millä raportilla pala testataan.
[Firebase-emulaattorikokeiden ajo-ohje](../../../apps/work-report-relay/README.md) kokoaa tavallisen sarjan, pääsytarkistusten vastauskentät, säilytyksen, ylläpidon eheyskokeet ja erikseen ajettavan 1 000 raportin mitoituskokeen. Siitä löytyvät myös pilottiprojektissa ja asiakaslaitteilla tarvittavat näytöt.
Työraportin ensimmäisen
toimituksen rajaus sekä [pilvivälityksen ajotapa ja Firestore-tallennus](cloud-relay.md#ajotapa-ja-tallennus)
on sovittu. Myös raportin lähetyksen vähimmäistiedot sekä
[Google-kirjautuminen, laitteella säilyvä istunto ja hyväksyttyjen tilien pilvioikeudet](cloud-relay.md#sovittu-kirjautuminen-ja-pilvioikeudet)
on sovittu. [Rekisteröityminen on suljettu](cloud-relay.md#suljettu-rekisteröityminen):
aluksi hyväksytään kaksi tiliä, ja Functions tarkistaa raporttioikeudet
jokaisessa pyynnössä. Android jaetaan aluksi suoraan asennettavana APK:na.
[App Check](app-check.md) kuuluu Androidin suojaussuunnitelmaan.
[Desktopin ensiversio hyväksyttiin 17.11.2026](app-check.md#desktopin-hyväksytty-ensiversio):
Google/Firebase-kirjautuminen ja säilyvä istunto, toimiston rajattu
raporttiluku ilman App Check -vaatimusta. Oma laitetodiste jää myöhemmäksi.
[Pilvi-istunnon koe](desktop-cloud-session.md) ja tarkat toteutussopimukset
viimeistellään ennen oikeaa pilvikäyttöä.
[Salausrajaus hyväksyttiin 17.11.2026](payload-encryption.md#hyväksytty-ensiversion-rajaus):
ensiversiossa HTTPS ja Firestoren oletussalaus; päästä päähän -salaus
jää myöhemmäksi. Nykyinen JSON-siirtosopimus ja pilven sisältövalidointi säilyvät.
Projektin omistaja hyväksyy toteutussopimuksen ja tarvittavat uudet
riippuvuudet erikseen.
Uudelle toteuttajalle yhteinen lähtökohta on [lukureitti ja vastuut](#lukureitti-ja-vastuut).

## Koko ketjun katselmus

Suunnitelma käytiin läpi 17.11.2026 keskustelusimulaatiossa. [Kolmen päivän kylppäriraportti](cloud-relay.md#json-esimerkki-monipäiväisestä-raportista) on ketjun yhteinen esimerkki. Android lukitsee raportin lähetyksessä. Kadonneen vastauksen jälkeen sama pyyntö saa [alkuperäisen pilvikuittauksen](android-delivery.md#pilvitallennus-ja-kuittaus). [Pilvihaku](read-api.md#synteettinen-esimerkki) ja [desktopin alkuperäinen](local-read-contract.md#alkuperäisen-erillinen-katselu) säilyttävät kaikki kolme päivää, viisi tarvikeriviä, koko työntekijän viestin ja ensimmäisen vastaanottoajan. Pelkän toimistoviestin sisältävä esimerkki käyttää omaa raporttitunnistetta.

Toimisto tallentaa lisätietonsa, korjaa [työversion vedeneristyksen](content-save.md#esimerkki-ja-tallennuspyyntö) 8 tunnista 7,25 tuntiin ja merkitsee raportin käsitellyksi. Uusintahaku säilyttää alkuperäisen 20 h ja paikallisen työversion 19,25 h. [Avaa PDF](pdf-preview-contract.md#yksi-valmistelu-post-ja-irrotettu-tulostussisältö) muodostaa tulosteen tallennetusta työversiosta. Pilotissa tarkistetaan [1 000 raportin hakurajan mitoitus](read-api.md#hyväksytyt-haun-aika--ja-määrärajat) yhden yrityksen 365 vuorokauden aineistolle. Laitteiden, palvelun ja paketoidun desktopin testit kuuluvat toteutukseen.

Ensimmäisen lähetyskokeen [lokitarkistus](quality-and-testing.md#ensimmäisen-kylppäriraportin-lokitarkistus)
seuraa samaa raporttia kadonneesta kuittauksesta desktopin ensituontiin
ja todentaa toimiston pilvihaun lukuauditin sekä estojen hälytyksen.

## Ensimmäisen toimituksen työnkulku

Jäljellä olevan noin kolmen kuukauden tavoite on todentaa toimiva
Android–pilvi–desktop-ketju. Pilotissa on [yksi käyttöönotossa vahvistettu vastaanottava yritys](cloud-access-and-limits.md#pilotin-vastaanottava-yritys). Mobiilin yritysvalinta kuuluu myöhempään vaiheeseen.

1. Työntekijä nimeää Androidilla raportin yhdelle kohteelle ja voi
   täydentää samaa luonnosta useana päivänä. Lähetykseen tarvitaan nimi,
   kohde ja vähintään yksi kirjaus tai viesti toimistolle.
   [Lähetyksen vähimmäistiedot](module-and-desktop.md#lähetyksen-vähimmäistiedot)
   määrittelevät myös valinnaisen taloyhtiö- tai isännöintitiedon.
   Luonnos säilyy verkkokatkon ja sovelluksen sulkemisen yli. Raportti
   lähetetään pääsääntöisesti, kun työ on tehty ja kirjaukset ovat valmiit.
2. **Lähetä** lukitsee raportin heti ja tallentaa sen lähetysjonoon.
   Työntekijä voi lukea oman raporttinsa lukutilassa. Jos samaan kohteeseen
   tulee lisätöitä, työntekijä tekee uuden raportin vain lisätöistä.
3. Pilvi tallentaa raportin desktopin ollessa kiinni ja kuittaa
   tallennuksen Androidille. Toimisto käynnistää raporttihaun desktopissa.
   Desktopilla on pilveen vain lukuoikeus, ja se tallentaa raportin
   oikeaan paikalliseen yritystyötilaan. Raportin voi avata paikallisesta
   Työraportit-näkymästä ilman verkkoa myös uudelleenkäynnistyksen jälkeen.
4. Toimisto voi muokata raporttia desktopissa ja vaihtaa paikallisen
   **Käsittelemätön / Käsitelty** -merkinnän käsin. Nämä ominaisuudet
   kuuluvat ensimmäiseen versioon. Pilvessä säilyvä työntekijän
   alkuperäinen raportti pysyy lukittuna. Työntekijän viesti säilyy
   alkuperäisenä, ja toimistolla on erillinen **Toimiston lisätiedot**
   -kenttä. Työversion saa tallentaa keskeneräisenä
   [sovituilla vähimmäisehdoilla](module-and-desktop.md#työversion-tallennusehdot).
   [Kenttäjako](module-and-desktop.md#muokkausnäkymän-kentät) sekä
   [automaattitallennus ja poistuminen](module-and-desktop.md#automaattitallennus-ja-poistuminen)
   on hyväksytty. Takaisin säilyttää tallennetun sisällön; hylkäys koskee
   vain tallentamattomia muutoksia.
   [Hyväksytty tietomalli](local-data-and-module.md) erottaa
   alkuperäisen, sisältötyöversion, lisätiedot ja käsittelytilan.
   [SQLite-rakenne](desktop-storage-and-recovery.md) ja [paikalliset rajapinnat](local-api.md) ohjaavat myöhempää toteutusta.
   Käsittelyn automatisointi ja laskun muodostaminen raportista
   kuuluvat myöhempään vaiheeseen.
5. Toimisto voi halutessaan ottaa raportin PDF:ksi ja tulostaa sen.
   Kaikki raportin tekstit kuuluvat PDF:ään, myös työntekijän viesti ja
   toimiston omat lisätiedot. [PDF:n käyttöpolku ja tekninen toteutuslinja](pdf-and-print.md)
   sekä [tekninen sopimus](pdf-preview-contract.md) on hyväksytty.
   PDF muodostuu vain Avaa PDF -painalluksesta ja esikatselu toimii vain
   muistissa. Laskujen ulkoiseen arkistokansioon ei tehdä automaattista kopiota.

Kuittikuvat ja Androidissa valittava valmis työkohdelista kuuluvat
[myöhempiin laajennuksiin](module-and-desktop.md#myöhempi-kohdelista-ja-kuittikuvat).
Myös [desktopin pilvikuittaus](cloud-relay.md#myöhempi-desktopin-kuittaus),
asiakaskohdistus, tuotekoodit ja laskuluonnos ovat erillisiä jatkoja.
Kahden toimistokoneen synkronointi ja PostgreSQL:n käyttö yhteiselle
yritysdatalle käsitellään myöhemmin erillisenä kokonaisuutena. Paikallinen
kielimalli ja sen mahdolliset ulkoiset haut, kuten tuotehaku, kuuluvat
myöhempään suunnitteluun. Agentin hakutyökalut saavat omat rajatut
käyttöoikeutensa erillään raporttien hakuoikeudesta.
[AI-agenttien turvallisuusperiaatteet](../security-principles.md#ai-agentit)

Pidä raportin käsittely, pilvitallennus ja käyttöliittymät nykyisten
moduuli- ja adapterirajojen mukaisesti erillään. Sama raporttitunniste
säilyy Androidista pilven kautta desktopiin ja toimii myöhemmin
laskutuksen lähdeviitteenä. Säilytä vanhan aineiston luettavuus, kun
versionoitua JSON-siirtomuotoa laajennetaan. Laajempi työmääräysketju ja
yleinen ERP-synkronointi kuuluvat myöhempään suunnitteluun.

## Lukureitti ja vastuut

Aloita jokaisessa työpuussa [Git-juuren ohjeesta](../../../../AGENTS.md),
[sovelluksen pääohjeesta](../../../AGENTS.md) ja [tehtävän lukureitistä](../../README.md#työraportit-pilvivälitys-ja-android).
Koordinoinnin ja pilven lähtökohta on [pilvivälitys](cloud-relay.md),
desktopin [moduulin vastuu](../../modules/work-reports.md) ja Androidin
[sovellusrakenne](android.md) sekä [toimitussopimus](android-delivery.md).
Lue lisäksi muutettavan alueen oma `AGENTS.md`, jos sellainen on.
Alla oleva taulukko ohjaa yksittäisen kysymyksen omistavaan ohjeeseen.
Voimassa olevat ADR-päätökset ja sopimukset määräävät toteutuksen rajat.
Yhteiset pilvi- ja mobiilisopimukset sekä synteettiset raporttiesimerkit kuuluvat tähän kansioon.

Tarkista tehtävään soveltuvat paikalliset ohjeet, kuten
`.eky-local/local-toolchain-runbook.md` ja `.eky-local/work-reports/README.md`.
Gitistä ohitetut tiedostot voivat puuttua uudesta työpuusta.
Koordinoija kertoo toteuttajalle, mistä tehtävässä tarvittava paikallinen
ohje löytyy. Kone- ja ympäristökohtaiset tiedot pysyvät paikallisina.

| Aihe | Lähde |
| --- | --- |
| Raportin data, moduulirajat ja paikallinen desktop-vastaanotto | [Moduuli ja desktop](module-and-desktop.md) |
| Desktop-listan sovittu ulkoasu, ryhmitys, lajittelu ja rivimäärä | [Lista ja versiot](module-and-desktop.md#listan-suodatus-ja-version-näyttäminen) |
| Toimiston työversion hyväksytyt tallennusehdot | [Tallennusehdot](module-and-desktop.md#työversion-tallennusehdot) |
| Toimiston muokattavat kentät ja lisätiedot | [Sovittu kenttäjako](module-and-desktop.md#muokkausnäkymän-kentät) |
| Automaattitallennus, palaute ja poistuminen | [Sovittu tallennuskäytös](module-and-desktop.md#automaattitallennus-ja-poistuminen) |
| Miksi Työraportit on oma desktop-moduuli ja mitä se omistaa | [ADR-0014](../../decisions/ADR-0014-desktop-work-reports-module.md) ja [moduulin vastuu](../../modules/work-reports.md) |
| Hyväksytty SQLite-tietomalli ja moduuliraja | [Tietomalli ja moduulijako](local-data-and-module.md) |
| Hyväksytyt SQLite-taulut, rajoitteet, listaluku, sisältövalidointi ja palautus | [Desktopin SQLite ja palautus](desktop-storage-and-recovery.md) |
| Frontendin kansiot, API-client ja Electronin kytkennät; rakenne-ehdotus | [Frontend ja desktop](frontend-and-desktop.md) |
| Hyväksytyt näkymät, autosave, tallennuksen sulku, näkymäkonteksti ja elinkaari | [Desktopin näkymät ja elinkaari](desktop-views-and-lifecycle.md) |
| Laskutuksen kanssa tarkistettu sadasosa-/yksikkömalli | [Raportin ja laskun yhteiset tiedot](module-and-desktop.md#raportin-ja-laskun-yhteiset-tiedot) |
| Hyväksytty Androidin oma nimi/profiili ja raportin vapaaehtoinen tekijänimi | [Nimi ja profiili](android.md#oma-nimi-profiili-ja-raportin-tekijänimi) |
| Hyväksytty alusta alkava haku ja pysäytyssääntö sekä vastaanoton tarkennukset | [Desktopin vastaanotto](reception.md) |
| Hyväksytyt haun aika-/määrärajat, uusinta ja hallittu pysäytys | [Hakubudjetti](read-api.md#hyväksytyt-haun-aika--ja-määrärajat), [peruminen](reception.md#perumisen-ja-aikarajan-tarkennus) |
| Hyväksytyt paikallisen tilakyselyn rajat, tilaversio ja hakuyhteenvedon säilytys | [Tilan kysely](local-api.md#hyväksytty-tilakysely-ja-näkymän-elinkaari), [säilytys](local-api.md#hyväksytty-valmistuneen-haun-tuloksen-säilytys) |
| Hyväksytty hakuvastauksen, sivutuksen ja virhepalautteen perusmalli; tekniset tarkennukset | [Hakusopimus](read-api.md) |
| Haun aikana päivittyvä uusien raporttien määrä | [Määränäyttö](read-api.md#haun-aikana-näkyvä-raporttimäärä) |
| Hyväksytyt kenttä-, tunti-, määrä-, rivi- ja siirtokokorajat | [Validointi ja kokorajat](validation-and-limits.md) |
| Hyväksytty paikallisten luku-, tallennus- ja hakuoperaatioiden jako; tekniset tarkennukset | [Paikallinen API](local-api.md) |
| Hyväksytyt haun käynnistys-, tila- ja keskeytysvastaukset sekä puuttuva tilatieto | [Hakuoperaation vastaukset](local-fetch-contract.md) |
| Hyväksytty päättäminen, rinnakkainen tallennusvirhe, käyttäjäpalaute ja POST-odotus | [Haun päättäminen](fetch-finalization.md), [diagnostiikkatapahtumat](quality-and-testing.md#haun-hyväksytty-tapahtumasopimus) |
| Hyväksytty myöhäisen käynnistyksen esto, paikallinen lupa ja sen elinkaari | [Käynnistysluvan sopimus](fetch-start-admission.md) |
| Hyväksytty sivutuskäytös ja rajattu vastaanotto, tekniset tarkennukset | [Pilvisivutuksen ja sisällön suojaus](cloud-read-integrity.md) |
| Hyväksytty 365 vuorokauden säilytys ja yrityskohtainen toistonestomerkintä | [Säilytys ja toistonesto](cloud-retention.md) |
| Hyväksytty pilven kirjautuminen, oikeudet, työtilasidonta, pienemmät käyttörajat ja desktopin tahdistus | [Pilven pääsysopimus ja käyttörajat](cloud-access-and-limits.md) |
| Hyväksytty sisältötallennus: rivitunnisteet, pyyntö, kuittaus ja kadonnut vastaus | [Sisältötallennuksen läpikäynti](content-save.md) |
| Hyväksytyt kuittausten säilytys-, selvitysaika- ja paikalliset pyyntökokorajat | [Kuittausten elinkaari ja pyyntökoot](receipt-retention-and-limits.md) |
| Hyväksytyt paikallisten vastausten kokorajat ja tallennusvirheiden käyttäjäpalaute | [Paikalliset vastaukset ja tallennusvirheet](local-responses-and-save-errors.md) |
| Hyväksytyt sisältötallennuksen vastausrakenteet ja virhekoodit | [Vastausrakenteet ja virhekoodit](local-response-contract.md) |
| Hyväksytyt Toimiston lisätietojen ja käsittelymerkinnän tallennusvastaukset | [Lisätietojen ja käsittelymerkinnän vastaukset](local-response-contract.md#lisätietojen-ja-käsittelymerkinnän-vastaukset) |
| Hyväksytyt raporttilistan ja raportin avaamisen vastausrakenteet | [Paikalliset lukuvastaukset](local-read-contract.md) |
| Hyväksytty alkuperäisen raportin erillinen katselu | [Alkuperäisen lukuvastaus ja käyttö](local-read-contract.md#alkuperäisen-erillinen-katselu) |
| Hyväksytyt listan haku- ja lajittelupyynnöt | [Listan hakusopimus](local-list-query.md) |
| Hyväksytty toimiston PDF: koko teksti, käyttöpolku ja toteutuslinja | [PDF ja tulostus](pdf-and-print.md) |
| Hyväksytty PDF:n HTTP/IPC, täsmätavut, muistiesikatselu, tulostus ja vienti uutena tiedostona | [PDF:n tekninen sopimus](pdf-preview-contract.md) |
| Toteutuksen rinnalla tehtävä diagnostiikka, lokitus ja testaus | [Laatu- ja testaussuunnitelma](quality-and-testing.md) |
| Tokenien rajat, kerroksittaiset suojaukset ja avoimet turvallisuussopimukset | [Suojausten todentamisehdotus](quality-and-testing.md#turvallisuusrajat-ja-niiden-todentaminen) |
| Desktopin avoimet käyttövalinnat ja tekniset sopimukset | [Jäljellä oleva toteutussuunnittelu](module-and-desktop.md#desktopin-jäljellä-oleva-toteutussuunnittelu) |
| Miksi Firebase valittiin ja miten pilvivälitys toimii | [ADR-0013](../../decisions/ADR-0013-work-reports-cloud-relay.md) ja [pilvivälitys](cloud-relay.md) |
| Android-projektin hyväksytty sijainti ja sisäinen rakenne | [ADR-0012](../../decisions/ADR-0012-android-app-project-location.md) ja [Androidin kerrosjako](android.md) |
| Hyväksytty offline-jono, lähetys, pilvikuittaus, uusinta, paikallinen suojaus ja Androidin backup-/siirtorajaus | [Androidin toimitussopimus](android-delivery.md) |
| App Check, APK-jakelun asetukset ja desktopin hyväksytty ensiversio | [App Check](app-check.md) |
| Hyväksytty HTTPS/Firestore-salausrajaus ja myöhempi sisältösalaus | [Raporttisisällön salaus](payload-encryption.md) |
| Hyväksytty desktopin kirjautumiskulku ja istunnon elinkaari; yhteensopivuuskoe vielä tekemättä | [Desktopin pilvi-istunto](desktop-cloud-session.md) |

## Ehdotettu etenemisjärjestys

**Työnjako hyväksytty 24.11.2026.** Omistaja perustaa ensin EKYn oman
Firebase-projektin ja käy koordinoijan kanssa läpi sen perusasetukset.
Ensimmäinen raportti kulkee paikallisessa emulaattorikokeessa.
Kun yhteinen raporttisopimus on todennettu paikallisessa kokeessa,
desktopin vastaanotto ja Androidin verkoton luonnos etenevät rinnakkain
(kohdat 4 ja 5). Alustakohtaiset kirjautumis- ja suojauskokeet
aloitetaan varhain. Kunkin toteutuspalan aloitus sovitaan erikseen.
[Firebase-osuuden aloitus](cloud-relay.md#ennen-firebase-osuuden-toteutusta) kokoaa ensimmäisen toteutuspalan avoimet päätökset.

1. **Siirtosopimus ja toteutusrajat.** Viimeistele yhteinen versioitu
   raportti, lähetys-/lukusopimukset, toistonesto, yrityssidonta ja
   synteettiset sopimusesimerkit. Viimeistele sovitun Google-kirjautumisen
   ja kahden oikeusjoukon [identiteettivaiheen sopimus](../../product/user-roles.md#pysyvä-readiness-gate),
   mukaan lukien jäsenyys, peruminen, laitteen katoaminen ja työtilasidonta.
   Kansioiden ja SQLite-suhteiden ehdotus on [paikallisessa tietomallissa](local-data-and-module.md).
2. **Rajattu pilvivälitys.** Aloita emulaattoreilla: lähetys,
   Firestore-tallennus, työntekijän oma luku ja toimiston yritysrajattu
   haku. Todista puuttuva/väärä identiteetti, väärä yritys, toimiston
   kirjoituskielto, sama raportti uudelleen ja kadonnut kuittaus.
   Google ylläpitää alustaa; EKYn validointi, oikeudet, rajat, turvalliset
   lokit ja niiden testit kuuluvat tähän palaan. Mobiilikirjautumisen,
   jäsenyyden ja etäkirjoituksen toteutus edellyttää hyväksyttyä
   identiteettivaihetta myös emulaattorissa; testiympäristö ei ohita porttia.
3. **Varhainen kirjautumis- ja suojauskoe.** Pilvipalan yhteydessä
   rajataan pienet Androidin APK-/App Check- ja desktopin Google →
   Firebase -istunto-/suojauskokeet. Todennetaan
   [desktopin hyväksytty lukurajaus](app-check.md#desktopin-hyväksytty-ensiversio)
   ja Authentication-tuotteen asetusten yhteensopivuus sen kanssa.
   Koe saa ennen toteutusta oman rajatun, hyväksytyn sopimuksensa.
   Se ei edellytä koko Työraportit-näkymää eikä oikeaa asiakasdataa.
4. **Androidin verkoton kirjaus ja lähetys, rinnakkain desktopin kanssa.** Aloita Android Studion virtuaalitabletilla. Testaa ensin luonnoksen säilyminen uudelleenkäynnistyksessä ja sitten lukitus, lähetysjono ja uusinta paikallisia Firebase-emulaattoreita vasten. Toista toimitusketju ennen pilottia fyysisellä tabletilla ja todenna samalla [allekirjoitetun APK:n App Check](app-check.md#androidin-suora-apk-jakelu).
5. **Desktopin paikallinen moduuli ja pilvikytkentä, rinnakkain Androidin kanssa.** Sovita moduuli
   0.3.2:n työtilarekisteriin ja [aktiivisen yrityksen valintaan](cloud-access-and-limits.md#desktopin-yrityssidonta).
   Oma domain ja käyttötapaukset voidaan tarvittaessa toteuttaa rajatusti
   erillisessä työpuussa aikaisemmin synteettisellä pilvilukuportilla.
   Ensimmäinen pala todistaa tuonnin, listan, avauksen ja uudelleenkäynnistyksen.
   Seuraavat palat lisäävät hyväksytyn muokkauksen, automaattitallennuksen,
   käsittelymerkinnän ja PDF:n. Työtila-, sulku- ja palautusrajat
   todennetaan osana kunkin palan kytkentää.
6. **Koko ketjun ja kattavuuden tarkistus.** Todista monipäiväinen
   raportti ja pelkkä toimistoviesti Androidista pilven kautta desktopiin,
   verkoton käyttö, uusinnat, estot ja palautus. Koko ketjun testi
   täydentää kunkin palan testejä. Tarkista myös testien vastuut ja
   mahdollinen tarpeeton toisto säilyttäen eri luottamusrajojen näytön.

### Pilven jälkeinen työnjako

Yhteiseltä lähtöpohjalta jatkettu [pilven sivutuskoe](../../../apps/work-report-relay/README.md)
toteuttaa toimiston ja työntekijän haut. Molemmat asiakkaat jatkavat
samalla reitillä palvelimen palauttamasta jatkotunnisteesta.
[Hakusopimus](read-api.md) määrittää eräkoon, järjestyksen ja virheet.

Ensimmäisen yhteisen lähetyskokeen revisio on `ad6aa3759be86a5357ed1db23c7b16d2210fe17b`
haarassa `codex/work-reports-pilot-handoff`. Paikallinen jatkohaara
`codex/work-reports-emulator-acceptance` sisältää lisäksi molemmat pääsyn
tarkistusreitit, sivutuksen, käyttörajat, säilytyksen ja pilotin mitoituskokeen.
Koordinoija antaa molemmille toteuttajille saman täyden lähtörevision.
Kumpikin aloittaa siitä omassa työpuussaan ja kuittaa revision ennen ensimmäistä muutosta.
Tarkka ajettu revisio löytyy [paikallisen ylläpito-ohjeen](#lukureitti-ja-vastuut) testituloksista.
Lue juuren ja sovelluksen AGENTS-ohjeet,
oma [lukureitti](../../README.md) sekä työpuussa saatavilla oleva paikallinen ylläpito-ohje.
Kumpikin käyttää samaa [kolmen päivän kylppäriraporttia](../../../apps/work-report-relay/test/fixtures/bathroom.json)
ja [pelkän toimistoviestin raporttia](../../../apps/work-report-relay/test/fixtures/message.json).
Revisiossa `18b85f8c` paikallinen testisarja läpäisi 91/91 testiä kahdessa
puhtaassa ajossa. Molemmat mitoituskokeet läpäisivät, myös 1 000
enimmäiskokoisen raportin haku. [Ajo-ohje ja kokeiden rajaus](../../../apps/work-report-relay/README.md)

| Vastuu | Ensimmäinen toimitus ja sen tarkistus |
| --- | --- |
| Kokonaisuuden ja pilven koordinointi | Ylläpidä yhteistä Firebase- ja raporttisopimusta. Anna toteuttajille yhteinen tehtävätunnus ja lähtörevisio. Katselmoi kummankin valmistuneen työpaketin koodi ja korjaukset, kokoa päätöskysymykset omistajalle ja varmista lopuksi yhteiskokeen tulos. |
| Desktop omassa työpuussaan | Tuo esimerkkiraportti oikean yrityksen SQLiteen. Toimisto näkee sen listassa ja voi avata sen myös ohjelman uudelleenkäynnistyksen jälkeen. Uusintahaku tuottaa yhden paikallisen alkuperäisen. Testaa myös yritysvalinta ilman aktiivista työtilaa. |
| Android omassa työpuussaan | Tallenna sama monipäiväinen luonnos verkotta, sulje sovellus ja jatka saman luonnoksen muokkaamista [tabletin raporttilistasta](android.md#tabletin-näkymäehdotus). Tarkista, että yhteenveto sisältää kaikki kirjaukset ja viestin. |

**Desktop-toteuttajan tehtävä ensimmäisen raporttilistan yhteydessä.**
Poista [sivuvalikon](../../../apps/web/src/layout/Sidebar.tsx) Päätoiminnot-osiosta
passiiviset **Kohteet**- ja **Työmääräykset**-painikkeet Myöhemmin-teksteineen.
Lisää **Työraportit** aktiiviseksi valinnaksi, kun sillä pääsee nykyisen
yrityksen paikalliseen raporttilistaan. Siivous koskee näitä valikkopaikkoja.
Kohde säilyy raportin kenttänä, ja tulevien moduulien vastuut löytyvät moduuliohjeista.

Tarkista sovelluksen kautta, että Asiakkaat, Laskutus ja Oma yritys avautuvat
edelleen, Työraportit avaa listan ilman pilvihakuja ja yritysvalinta ilman
aktiivista työtilaa toimii kuten ennenkin. Vertaa laskulistaa ja raporttilistaa
rinnakkain. Käytä [jaettuja lajittelu- ja sivutusohjaimia](../../../apps/web/src/shared/invoiceList/index.ts)
ja raportin [omia sarakkeita](desktop-views-and-lifecycle.md#näkymät-ja-omistettu-käyttöliittymätila).
Päivitä sivuvalikon ja näkymänvaihdon testit samalla.

Koordinoija ylläpitää yhtä aktiivista jatkamiskohtaa tämän suunnitelman alussa.
[Toimeksiantojen kuittaus ja yhteiskoe](first-client-assignments.md#kuittaus-ja-yhteiskoe)
kertovat, mitä seuraavalle tekijälle välitetään. JSON-kentän, kuittauksen,
virhekoodin tai oikeuden muutostarve käsitellään koordinoijan kautta ennen
kummankaan asiakkaan sopimusmuutosta. Omistaja ratkaisee muuttuvat vaatimukset.

Työraporttien pohjana on päähaaraan yhdistetty [desktopin 0.3.2-pilotti](https://github.com/eky-software/eky/commit/372eaa3e18e4b4103b76837aabd4ffd2b3e71bb6).
Se sisältää Electron 44.11.5:n, better-sqlite3 13.1.1:n ja työtilarekisterin v2:n.
Desktopin toteuttaja testaa SQLite-tuonnin ja palautuksen paketoidussa sovelluksessa.
Pilvi-istunto, PDF:n katselu ja tulostus tarkistetaan omissa toteutuspaloissaan.
Paketoinnin ja ajurin tausta on [desktopin riippuvuusarviossa](../local-desktop-dependency-review.md).

Yhteisiä alueita ovat migration manifest ja schema-/restore-kytkentä,
backendin composition, API-clientin exportit, webin navigaatio,
Electronin main/preload/protokollapolitiikka sekä observability ja
diagnostiikan lukuketju. Myös workspace-/lockfile- ja CI-muutokset
sovitetaan yhteen; pilvisovelluksen oma kansio ei tee niitä riippumattomiksi.
Sovi kullekin yhteiselle alueelle muutoksen tekijä ja integrointijärjestys.
Älä varaa migraationumeroa tai rakenna toista sulku-/backup-palvelua
rinnakkaisen työn kiertämiseksi.

[Diagnostiikka, lokitus ja testit](quality-and-testing.md) kuuluvat jokaiseen
toteutuspalaan. Lopun kattavuuskatselmus ei siirrä niitä myöhemmäksi.
Erilliset kokeet käyttävät synteettistä dataa ja rajattua testiympäristöä.
Kirjautumis-/suojauskokeen onnistuminen ei yksin todista koko raporttiketjua.

## Seuraava suunnittelupäätös

Raportin vähimmäistiedot, Google-kirjautuminen, laitteella säilyvä
istunto, suljettu rekisteröityminen ja kahden pilvioikeusjoukon rajaus
on sovittu. Myös desktopin paikallinen muokkaus ja käsin vaihdettava
käsittelymerkintä kuuluvat ensimmäiseen versioon. Työntekijän viesti
säilyy alkuperäisenä, ja Toimiston lisätiedot on oma paikallinen kenttä.
Keskeneräisen työversion tallennuksen vähimmäisehdot on sovittu.
Myös listan laskulistaa vastaava ulkoasu, neljä lajitteluvaihtoehtoa
ja rivimäärävalinta on sovittu
[listan suunnitelmassa](module-and-desktop.md#listan-suodatus-ja-version-näyttäminen).
Oletuksena käsittelemättömät näkyvät ensin ja käsitellyt niiden jälkeen.
Myös [muokkausnäkymän kenttäjako](module-and-desktop.md#muokkausnäkymän-kentät)
sekä [automaattitallennus, Takaisin ja hylkäys](module-and-desktop.md#automaattitallennus-ja-poistuminen)
on hyväksytty. Tallennus päivittää saman raportin paikallisia tietoja;
pelkkä toimiston lisätieto ei vaadi uuden raportin luomista tai
alkuperäisen sisällön kopiointia.

[Paikallinen tietomalli ja moduulijako](local-data-and-module.md) on hyväksytty:
JSON-alkuperäinen, relaatiomuotoinen sisältötyöversio, toimiston lisätiedot
ja käsittelytila kuuluvat saman raportin alle. Work Reports omistaa
raporttidokumentin ja sen toimistokäsittelyn, ja raja on kirjattu myös
[moduulin vastuudokumenttiin](../../modules/work-reports.md) sekä pääohjeisiin.

[Vastaanoton hyväksytty malli](reception.md) säilyy. Haku pysähtyy ensiversiossa
virheelliseen tai ristiriitaiseen raporttiin; aiemmat tallennukset säilyvät.
Myös jokaisen manuaalisen hakukierroksen aloittaminen alusta ilman
pysyvää kursoria on hyväksytty. Myös [hakuvastauksen, sivutuksen ja
virhepalautteen perusmalli](read-api.md) on hyväksytty. Pilvihaun tekninen
enimmäiserä on 20 kokonaista raporttia. Paikallisen listan 5 / 20 / 50 / 100
-rivivalinta ja oletus 20 säilyvät laskutuksen mukaisina erillään pilvihausta.
Myös [haun aika- ja määrärajat](read-api.md#hyväksytyt-haun-aika--ja-määrärajat),
uusintamalli ja [hallittu pysäytys](reception.md#perumisen-ja-aikarajan-tarkennus)
on hyväksytty 17.11.2026. Myös [paikallisen tilan kysely, tilaversio ja
hakuyhteenvedon säilytys](local-api.md#hyväksytty-tilakysely-ja-näkymän-elinkaari)
on hyväksytty samana päivänä. Myös [tarkat vastausrakenteet ja virhekoodit](local-fetch-contract.md)
on hyväksytty 17.11.2026. Myös [päättämisen lisävirhe, toimistolle näytettävä palaute ja POST-odotusrajat](fetch-finalization.md)
sekä tarkat diagnostiikkatapahtumat on hyväksytty. Tilavastauksessa on nyt
kahdeksan kenttää. [Paikallisen käynnistysluvan elinkaari](fetch-start-admission.md)
on hyväksytty 17.11.2026. Myös [sivutuksen käytös ja
rajattu vastaanotto](cloud-read-integrity.md#hyväksytty-sivutuksen-käytös-ja-rajattu-vastaanotto)
on hyväksytty. Myös kursorin tarkka suojaus hyväksyttiin kohdan 2 mukana.
Yhteinen v1-jäsennys hyväksyttiin kohdassa 3. Paikallisen alkuperäisen
vertailu ja WR_FETCH_LOCAL_ORIGINAL_INVALID-tarkennus hyväksyttiin
kohdassa 4. Cursor-virheen paikallinen tilakytkentä on hyväksytty kohdassa 5.
[365 vuorokauden säilytys ja yrityskohtainen toistonestomerkintä](cloud-retention.md)
on hyväksytty 17.11.2026. Myös [pilven kirjautuminen, oikeudet,
työtilasidonta ja pienemmät käyttörajat](cloud-access-and-limits.md)
sekä desktopin lukupyyntöjen tahdistus on hyväksytty.
Myös [Androidin offline-jono, lähetys ja pilvikuittaus](android-delivery.md),
yhteinen v1-siirtosopimus sekä Androidin backup-/siirtorajaus on hyväksytty.
Myös [desktopin SQLite ja palautus](desktop-storage-and-recovery.md),
mukaan lukien keskeneräisen työversion puuttuva päivä, on hyväksytty.
Myös [desktopin näkymät ja elinkaari](desktop-views-and-lifecycle.md) sekä
[Androidin nimi-/profiilimalli](android.md#oma-nimi-profiili-ja-raportin-tekijänimi)
on hyväksytty. authorName kuuluu nyt ensimmäisen v1:n suunniteltuun
sallittuun sisältöön ja päivitettyyn esimerkkiin.
Myös [PDF:n katselun, tulostuksen ja viennin tekninen sopimus](pdf-preview-contract.md)
tarkennettiin 27.11.2026: vain Avaa PDF muodostaa PDF:n ja esikatselu
toimii vain muistissa myös tuotannossa. Ei pysyvää PDF-arkistoa
tai automaattista kopiota käyttäjän valitsemaan laskuarkistoon.
[Koko ketjun katselmus](#koko-ketjun-katselmus) yhdistää nämä päätökset.
Omistaja vahvisti samalla, että myös nämä polut
kuuluvat moduulin [diagnostiikka-, lokitus- ja testisopimukseen](quality-and-testing.md#hakuoperaation-tila-ja-diagnostiikka).

[Kenttä-, tunti-, määrä-, rivi- ja kokorajat](validation-and-limits.md) on hyväksytty
16.11.2026. Myös [desktopin paikallisen API:n käyttötapausjako](local-api.md)
on hyväksytty: erilliset luvut, kolme paikallista tallennusta, tallennustuloksen
selvitys sekä pilvihaun käynnistys, tila ja keskeytys. Rajapinnat kytketään toteutuksessa omistavaan runtimeen. Myös
[sisältötallennuksen malli](content-save.md) on hyväksytty: rivitunnisteet,
koko sisältötyöversion tallennus, revision tarkistus, atominen kuittaus ja
kadonneen vastauksen käsittely. Myös [kuittausten säilytys-, selvitysaika- ja
paikalliset pyyntökokorajat](receipt-retention-and-limits.md) on hyväksytty:
7 vrk, 2 minuutin automaattiset tilakyselyt sekä 384 / 64 / 1 KiB.
Myös [paikallisten vastausten kokorajat ja tallennusvirheiden käsittely](local-responses-and-save-errors.md)
on hyväksytty: lista 1 MiB, avaus 768 KiB, alkuperäinen 384 KiB,
kuittaus/tila 4 KiB ja HTTP-virhe 8 KiB. Myös
[sisältötallennuksen tarkat vastausrakenteet ja virhekoodit](local-response-contract.md)
on hyväksytty. Myös
[Toimiston lisätietojen ja käsittelymerkinnän tallennusvastaukset](local-response-contract.md#lisätietojen-ja-käsittelymerkinnän-vastaukset)
on hyväksytty. Myös [raporttilistan ja raportin avaamisen vastaukset](local-read-contract.md)
on hyväksytty. Myös [alkuperäisen raportin erillinen katselu](local-read-contract.md#alkuperäisen-erillinen-katselu)
on hyväksytty: lukuvastaus, muuttumaton sisältö ja keskeneräisten muutosten säilyminen.
Myös [listan haku- ja lajittelupyynnöt](local-list-query.md) on hyväksytty.
[PDF:n ja tulostuksen](pdf-and-print.md) sisältö, käyttöpolku ja tekninen
vastuunjako on hyväksytty: raportti on toimiston käyttöön, kaikki teksti
sisällytetään ja sama vahvistettu PDF palvelee katselua, tulostusta ja vientiä.
PDF:n [HTTP-/IPC-sopimus, resurssirajat, elinkaari ja vientirajaus](pdf-preview-contract.md)
on hyväksytty kohdassa 6 ja päivitetty muistiesikatselulle 27.11.2026.
Muistiesikatselun ja viennin näyttö kerätään erikseen. Omistaja hyväksyi muuttamattomat Source Sans 3 Regular- ja Bold-fontit sekä Adoben tekijänoikeusilmoituksen ja OFL 1.1 -lisenssin toimittamisen niiden mukana.
Pilven kursorisuojaus on hyväksytty kohdassa 2.
[Diagnostiikka, lokitus ja testit](quality-and-testing.md) suunnitellaan ja
rakennetaan jokaisen toteutuspalan rinnalla yhteisten EKY-ohjeiden mukaan.
Omistaja vahvisti 17.11.2026 turvallisuuden ensisijaisuuden myös näissä
sopimuksissa: epäluotettu raporttisisältö ei saa muuttua SQL:ksi, HTML:ksi,
komennoksi, tiedostopoluksi tai oikeudeksi. Nykyiset suojausvelvoitteet ja
niitä tarkentavat ehdotukset ovat [pilvivastaanoton suunnitelmassa](cloud-read-integrity.md).
Suunnittelu jatkuu pala kerrallaan; sovelluskoodia ei vielä tehdä.
[Desktopin jäljellä olevat asiat](module-and-desktop.md#desktopin-jäljellä-oleva-toteutussuunnittelu)
sisältävät kansio- ja SQLite-rakenteen viimeistelyn, hyväksyttyjen API-/PDF-
sopimusten toteutuskytkennät, kirjautumiskokeen, jäljitettävyyden ja palautusnäytön.
Desktopin käyttötapa ja moduulin perusrakenne on sovittu; seuraava vaihe
on avoimien teknisten kohtien kokoaminen rajatuiksi toteutuspaloiksi.
[Frontendin ja Electronin rakenne-ehdotus](frontend-and-desktop.md) sekä
[tokenien ja muiden suojausten tarkennus](quality-and-testing.md#turvallisuusrajat-ja-niiden-todentaminen)
on kirjattu 17.11.2026. Pilven istunnon peruminen, käyttörajat ja
desktopin kirjautumiskulku hyväksyttiin kohdassa 2. Kirjautumis-/lukurajauskoe
sekä sovittimien ja asetusten yhteensopivuus ovat vielä todentamatta.
Pilven ja Androidin toteutus noudattaa [pääsysopimusta](cloud-access-and-limits.md) ja [offline-jonon toimitussopimusta](android-delivery.md). Ohjelmiston hyväksyntänäyttö kertyy toteutuspalojen testeistä.
Todista erillisessä kokeessa desktopin Google-kirjautumisen,
Firebase-istunnon ja hyväksytyn lukurajauksen toimivuus. Androidin
App Check todennetaan allekirjoitetulla APK:lla kohdelaitteessa.
Sovi pysäyttävän vastaanottovirheen selvitysmenettely ja erikseen
mobiilin pysyvästi hylätyn lähetyksen käsittely. Erota virheen korjaus uudesta lisätyöstä.
Kirjaa kunkin toteutuspalan rajaus, muutettavat polut ja testit.
Katselmoi sopimus ennen ensimmäistä toteutuspalaa ja toteutunut muutos
ennen hyväksyntää [EKY:n työnkulun](../../ai/workflow.md) mukaan.

## Jäljellä olevat suunnittelupalat

Ensiversion suunnittelu on jaettu kuuteen palaan. Kohdat 1–6 on
hyväksytty. [Keskustelusimulaation tulos](#koko-ketjun-katselmus) on kirjattu tämän suunnitelman alkuun.
Hyväksynnät ovat suunnittelupäätöksiä, eivät toteutuksen testinäyttöä.

1. **Hyväksytty.** [Pilviraporttien säilytys, poisto ja vanhan lähetyksen uusinta](cloud-retention.md).
2. **Hyväksytty.** [Pilven kirjautuminen, oikeudet, työtilasidonta ja pienemmät käyttörajat](cloud-access-and-limits.md).
   Myös desktopin tahdistus ja toimiston lukureitin kursorisuojaus hyväksyttiin.
3. **Hyväksytty.** [Androidin lähetys, pilvikuittaus, omien raporttien luku ja offline-jono](android-delivery.md).
   Myös yhteinen v1-jäsennys, lähetyksen sisältövertailu, yritysraja ja backup-/siirtorajaus hyväksyttiin.
4. **Hyväksytty.** [Desktopin SQLite-rakenne ja palautus](desktop-storage-and-recovery.md).
   Myös puuttuva työversion päivä, alkuperäisvertailu ja sisältövalidaattori hyväksyttiin.
5. **Hyväksytty.** [Desktopin näkymät, tallennus ja elinkaari](desktop-views-and-lifecycle.md).
   Myös myöhäisen tallennuksen sulku, näkymäkonteksti, hakuomistajuus ja turvallinen poistuminen hyväksyttiin.
6. **Hyväksytty.** [PDF:n katselun, tulostuksen ja viennin tekninen sopimus](pdf-preview-contract.md).
   Vain Avaa PDF muodostaa PDF:n. Esikatselu on 27.11.2026 tarkennuksen
   mukaan vain muistissa, ilman laskuarkistokopiota; erillinen vienti
   tehdään edelleen vain uutena tiedostona.
   [Sisältö ja käyttöpolku](pdf-and-print.md) ovat hyväksyttyjä.

Toteutuksen aikana jokaisen palan testit ja diagnostiikka osoittavat sen toiminnan. [Koko ketjun testisuunnitelma](quality-and-testing.md#testit-jokaisen-toteutuspalan-rinnalla) yhdistää palat.
