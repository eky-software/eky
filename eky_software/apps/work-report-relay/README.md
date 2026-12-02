# Työraporttien Firebase-emulaattorikokeet

Omistajan kaksivaiheisen yritysparivahvistuksen paikallinen hyväksyntäkoe ajetaan tämän paketin komennolla `pnpm test:owner`. Koe käyttää demo-projektin Auth- ja Firestore-emulaattoreita ja omia synteettisiä käyttäjiä.

Komento `pnpm test:owner-http` ajaa saman käyttöönoton Functions-emulaattorin `ownerWorkspaceConfirmation`-funktion kautta. Aloitus ja vahvistus ovat POST-operaatioita poluissa `/v1/owner/workspace-confirmations/start` ja `/v1/owner/workspace-confirmations/confirm`. Sovellus hyväksyy enintään 4 KiB:n v2-valinnan ja vastaanottaa Firebase-istunnon Authorization-otsakkeessa. Koe mittaa erikseen myös alustan vastauksen virheelliseen JSON:iin ennen handleria. Funktio käynnistää tietokantasovittimen vain kiinteässä paikallisessa demoympäristössä.

Kokeessa Auth-emulaattorin tunnistama työntekijä lähettää vapaasti täytetyn v1-raportin funktion paikalliselle vastineelle. Toimisto hakee alkuperäisen raportin saman funktion kautta. Firebase Admin SDK lukee jokaisella pyynnöllä yritysjäsenyyden ja oikeudet Firestore-emulaattorista. Työntekijän ja toimiston käyttämiltä asiakkailta on suljettu suora pääsy tietokantaan.

### Kertavahvistuksen säilytys

Aloitus varaa UUID:n ja valintatiivisteen atomisesti. Vahvistukseen on
viisi minuuttia palvelimen aloitusajasta. UUID-tietueeseen tallentuvat
aloitusaika ja väliaikainen sidontatiiviste. Palvelin johtaa tiivisteen
varmennetusta omistajasta, asetuksista ja kyseisestä pyynnöstä. Sama omistaja,
tuore Google-istunto ja nykyinen toimiston yritysjäsenyys tarkistetaan
vahvistettaessa. Asiakkuuden ja omistajan tunnisteita ei tallenneta selväkielisinä
uuteen vahvistusyritykseen.

Onnistunut vahvistus tyhjentää UUID-tietueen sisällön kulutustransaktiossa.
`createOwnerRetentionBatch`-sovittimen palauttama siivous tyhjentää käyttämättä jääneet yritykset
viiden minuutin rajan jälkeen enintään 100 tietueen erissä. Se poistaa
samassa transaktiossa mahdollisen aiemman tallennusmuodon UUID-viittauksen.
Siivous korvaa dokumentit samassa Firestore-transaktiossa olemassaoloehdolla. Myös vanhat tuntemattomat kentät tyhjenevät.
Molemmat tyhjät dokumentit säilyttävät omat toistonestoavaimensa pilotin
loppuun. Pilotin päätyttyä ylläpito sulkee ensin aloituksen ja vahvistuksen
ja odottaa käynnissä olevien kirjoitusten päättymistä. Sen jälkeen
`deleteClosedPilotOwnerReservations` poistaa kummastakin kokoelmasta
enintään 100 avainta kerrallaan, kunnes molemmat ovat tyhjiä.

Käyttämättömän yrityksen tiedot poistetaan aktiivikannasta 24 tunnin
sisällä. Suojatussa lauantain varmuuskopiossa vahvistuksen teknisiä
tietoja saa säilyttää enintään 90 päivää. Paikallinen hyväksyntäkoe
todentaa tietokantaoperaatiot. Ennen pilottikytkentää varmistetaan
siivousajon toistuvuus ja virhevalvonta myös häiriötilanteissa sekä
varmuuskopioiden, vientien ja aikapistepalautuksen säilytys.
Palautus ei saa ottaa käyttöön vanhaa vahvistusyritystä tai kadottaa
pilotissa edelleen tarvittavia toistonestoavaimia.

Sisäinen `runOwnerAttemptRetention` ajaa vanhenemissiivouksen yhdellä
aloitushetken UTC-rajalla. Ajoon mahtuu enintään kymmenen erää ja 15 sekuntia.
Tuloksessa on kaksi teknistä kenttää, `status` ja `code`.

| Tila | Koodi | Merkitys |
| --- | --- | --- |
| `complete` | `drained` | Kaikki ajon alussa vanhentuneet yritykset on käsitelty. |
| `incomplete` | `batch_limit` tai `time_budget` | Kaikkien erien valmistumista ei voitu vahvistaa ajon rajoissa. |
| `failed` | `store_unavailable` tai `invalid_limits` | Ajo keskeytyi tallennuksen, kellon tai ajon asetuksen virheeseen. |

Tietokannalle luovutetun erän kirjoituksen lopputulos voi jäädä epäselväksi
budjetin täyttyessä.
Uusinta lukee tilanteen uudelleen ja säilyttää aiemmin vahvistetun
siivouksen sekä toistonestoavaimet. Ajastuksen kutsuraja
`requireCompletedOwnerAttemptRetention` kuittaa onnistumisen vain tilasta
`complete`. Muut tilat päättävät kutsun virheeseen, jonka viesti muodostuu
vakiotunnisteesta ja tuloskoodista. Ajastus ja hälytys kytketään
erillisessä käyttöönotossa.

## Ajo

Tarvitset projektin Node 24- ja pnpm-työkaluketjun sekä Firebase CLI:n ja Java 21:n. Aja komennot `eky_software`-kansiosta.

```sh
pnpm --filter @eky/work-report-relay install --frozen-lockfile
pnpm --filter @eky/work-report-relay test:emulators
```

Testikomento käynnistää kolme emulaattoria paikallisosoitteessa, luo synteettiset toimijat ja lopettaa emulaattorit ajon jälkeen. Projektitunnus on kiinteä `demo-eky-work-reports`. Testikomennon käynnistin luo ajon ajaksi satunnaisen 32 tavun avaimen jatkotunnisteiden allekirjoittamiseen. Koe toimii ilman Google-tilille kirjautumista. Ensimmäisellä ajokerralla Firebase CLI saattaa ladata Firestore-emulaattorin.

V1-jäsennyksen, sisältövalidoinnin, jatkotunnisteen, käyttörajojen UTC-ikkunoiden, pyyntöbudjetin ja teknisen tapahtumalokin testit voi ajaa ilman emulaattoreita komennolla `pnpm --filter @eky/work-report-relay test`.

Samsung-pilotin oikeuskysely ja raportin lähetys käyttävät eri Functions-lähdepaketteja. Oikeuskyselyn aloitustiedosto on `src/pilot/index.mjs`. Lähetyksen paikallisen paketin aloitustiedosto on `src/pilot/submit.mjs`. Se vie vain `workerReportSubmit`-funktion, jonka reitti on `POST /v1/work-reports`. Paketilla on oma vaadittu ajotiliparametri `EKY_PILOT_SUBMIT_ACCOUNT` ja yksityinen kutsuoikeus. Oletusarvoinen emulaattoriajo käyttää edelleen demon aloitustiedostoa. Pilottipakettien rajat tarkistaa `pilotFunctionEntries.test.mjs`.

## Mitä ajo tarkistaa

| Tilanne | Odotettu tulos |
| --- | --- |
| Lähettäjä hukkaa vastauksen ja uusii saman lähetyksen rinnakkain | Firestoressa on yksi raportti. Alkuperäinen lähettäjä ja palvelimen vastaanottoaika säilyvät molemmissa kuittauksissa. Muuttunut sisältö samalla tunnisteella palauttaa `409 / report_conflict`. |
| Kaksi saman yrityksen työntekijää lähettää eri raportit | Kumpikin näkee omansa. Toimisto näkee molemmat. Saman raporttitunnisteen käyttäminen toisessa yrityksessä säilyttää yritysten erottelun. |
| Toimisto tai työntekijä hakee useita sivuja | Yhdellä sivulla on enintään 20 raporttia ja koko vastauksessa enintään 1 MiB. Jatkopisteenä on viimeisen palautetun raportin mikrosekunnin tarkka aika ja tunniste. Täyttä sivua voi seurata tyhjä loppusivu. |
| Jatko toisella tilillä, väärällä reitillä tai jäsenyyden sulkemisen jälkeen | Palvelin tarkistaa istunnon ja jäsenyyden uudelleen sekä varmistaa tunnisteen sidonnan. Vain sallittu toimistosivu tuottaa lukumerkinnän. |
| Toimiston luku ja oikeuksien ylitys | Hyväksytystä hausta tallentuvat toimija, yritys, aika ja määrä. Toimiston lähetys, työntekijän toimistohaku ja eri yrityksen valinta estyvät. |
| Käyttäjän tai yrityksen käyttöraja täyttyy | Palvelin palauttaa `429 / rate_limited` ja otsakkeessa `Retry-After` odotusajan sekunteina. Vastauksessa on vain versio ja virhe. |
| Firestore tallentaa pyyntövarauksen mutta käsittelijä menettää vahvistuksen | Toimisto saa `503 / service_unavailable`. Kiintiöstä kuluu yksi pyyntö. Raporttisivu ja toimiston lukumerkintä syntyvät vasta uuden haun onnistuessa. |
| Lähettäjä uusii jo vastaanotetun raportin, kun uusien raporttien päiväkiintiö on täynnä | Lähetyspyyntö kuluttaa oman paikkansa minuutti- ja tuntikiintiöstä. Lähettäjä saa alkuperäisen kuittauksen. |
| Firestore hylkää pakollisen lukumerkinnän | Toimisto saa `503 / service_unavailable` ja `Cache-Control: no-store`. Vastauksessa on vain virhe ja vastausversio. Aiempi merkintä säilyy. Uusi haku palauttaa alkuperäisen raportin ja lisää yhden lukumerkinnän. |
| Firestore tallentaa lukumerkinnän, mutta käsittelijä menettää vahvistuksen | Toimisto saa saman 503-virheen. Ensimmäinen merkintä löytyy tietokannasta. Uusi haku palauttaa raportin alkuperäisine lähetyskuittauksineen ja lisää toisen merkinnän. |
| Käyttäjältä puuttuu jäsenyys tai istunto | Funktio palauttaa `403 / forbidden` tai `401 / unauthorized`. Suora Firestore-luku ja -kirjoitus estyvät myös hyväksytyillä tunnuksilla. |
| Ylläpito sulkee jäsenyyden | Samalla Firebase-istunnolla tehty seuraava pyyntö estyy sekä työntekijällä että toimistolla. |
| Työntekijä antaa osoitteen, kaksi työpäivää, omia tekstejä ja tarvikkeelle oman yksikön | Toimisto saa raportin täsmälleen lähetetyssä muodossa. Valinnaiset kentät voivat puuttua. |
| Olematon kalenteripäivä tai virheelliset tunnin tai tarvikemäärän sadasosat | `400 / invalid_report`. Raportti ja tunnistevaraus jäävät syntymättä. Korjattu lähetys samalla ID:llä onnistuu. |
| Kelvollinen raportti on 262 144 UTF-8-tavua tai yhden tavun suurempi | Täsmälleen rajalla lähetys ja uudelleenhaku onnistuvat. Ylityksestä palautuu `413 / payload_too_large`. |

V1-tarkistus lukee alkuperäiset UTF-8-tavut, tarkistaa numeromerkinnät ja kenttien yksikäsitteisyyden sekä soveltaa [raportin sisältö- ja kokorajoja](../../docs/architecture/work-reports/validation-and-limits.md). Pakattu raportti palauttaa `415 / unsupported_media_type`. Emulaattorin oma HTTP-välikerros voi kuitenkin jäsentää ja purkaa bodyn ennen EKYn käsittelijää. Julkaistavan palvelun 256 KiB:n raja ennen jäsennystä ja purkua vaatii erillisen ratkaisun tai todennuksen. Allekirjoitetun Android-APK:n App Check, fyysinen TTL-poisto ja tuotannon IAM todennetaan pilottiympäristössä.

Toimiston ja työntekijän raporttisivut jakavat yrityksen lukukiintiön. Lähetysyrityksen kiintiö varataan ennen raportin sisältötarkistusta. Uuden raportin päiväkiintiö, raportti ja toistonestomerkintä tallentuvat samassa transaktiossa. Virheellinen laskuri pysäyttää pyynnön virheeseen `503 / service_unavailable`. Laskurin vanhenemisaika on 48 tuntia ikkunan päättymisestä. TTL-käytännön toiminta pilvessä tarkistetaan käyttöönotossa. [Käyttörajat ja asiakkaiden toiminta](../../docs/architecture/work-reports/cloud-access-and-limits.md#palvelimen-käyttörajat)

Vikatestit kutsuvat samaa HTTP-käsittelijää testiprosessin paikallispalvelimessa. Firestore-emulaattori hylkää tarkoituksella päällekkäisen lukumerkinnän. Kuittauksen katoamiskokeissa testisovitin palauttaa SDK:lle palveluhäiriön onnistuneen varaus- tai auditkirjoituksen jälkeen. Uusintahaku kulkee tavallisen Functions-emulaattorin kautta. Oikean verkkokatkon ja desktopin paikallisen vastaanoton kokeet kuuluvat omiin toteutuspaloihinsa.

Jatkohaku lähettää palvelimen palauttaman tunnisteen otsakkeessa `X-Eky-Work-Report-Cursor`. Ennen pilvikäyttöä tarkistetaan työntekijän kyselyn [yhdistelmäindeksi](firestore.indexes.json) oikeassa ympäristössä, avainten jakelu ja kierto Secret Managerilla sekä alustan lokirajaus. Desktop ja Android todentavat omissa kokeissaan sivujen vastaanoton. [Sivutuksen sopimus](../../docs/architecture/work-reports/cloud-read-integrity.md)

## Omistajavahvistuksen pilottilähde

Pilotin [aloituspiste](src/pilot/owner.mjs) käyttää yksityistä HTTPS-funktiota ja erillistä ajotiliä.
Palvelin lukee kohdeyrityksen ja projektin ylläpidon asetuksista sekä varmentaa projektin
ajoympäristöstä. `EKY_PILOT_OWNER_UID` yksilöi etukäteen hyväksytyn Firebase-käyttäjän.
Puuttuva tai kelpaamaton asetus sulkee reitin. Kelvollisilla asetuksilla molemmat reitit käyttävät
samaa omistaja-, yritysjäsenyys- ja kertakäyttötarkistusta kuin emulaattorissa.
Pilotin siivous ja sen valvonta valmistellaan ennen reittien avaamista.
[Kertavahvistuksen säilytysehdot](../../docs/architecture/work-reports/cloud-access-and-limits.md).

## Toimiston pilotin lukufunktio

Paikalliseen pilottikokeeseen valmisteltu [toimiston aloituspiste](src/pilot/office.mjs) määrittää yhden yksityisen HTTPS-funktion ja erillisen ajotilin. Oikeuskysely ja jokainen raporttisivu varmentavat käyttäjän sekä yrityksen toimisto-oikeuden. Sivun palautus edellyttää onnistunutta auditkirjausta. Androidin ja emulaattorin aloituspisteet säilyvät erillisinä.

Lukufunktioon sidotun salaisuuden `EKY_OFFICE_CURSOR_KEYRING` yhden version muoto on JSON-taulukko `[projectId, activeKid, [[kid, base64urlKey], …]]`. Projektitunnisteen pitää vastata funktion varmennettua ympäristöä. Versiossa on yksi tai kaksi eri 32 tavun avainta kanonisessa Base64url-muodossa ilman täytettä. [Kiertojärjestys ja käyttöönottokokeet](../../docs/architecture/work-reports/cloud-read-integrity.md#avaimen-omistaja-ja-kierto) koskevat kaikkia liikennettä palvelevia revisioita. Pilottifunktion julkaisu, salaisuuden luonti ja oikeuksien myöntäminen vaativat erilliset päätökset.

## Pääsy, säilytys ja ylläpito

| Paikallinen koe | Hyväksymisehto |
| --- | --- |
| Työntekijän `GET /v1/me/report-access` ja toimiston `GET /v1/office/report-access` | Pyyntö on bodyton ja ilman yritysvalintaa, kursoria tai querya. Enintään 4 KiB:n `no-store`-vastaus sisältää kentät `responseVersion`, `source` (ympäristö, Firebase-projekti ja pilviyritys), `uid` ja `actions`. Molemmat käyttävät yhteistä lukukiintiötä. Toimiston sivukohtainen audit syntyy raportteja haettaessa. |
| Jäsenyys tai Auth-istunto vaihtuu | Seuraava pyyntö tarkistaa oikeudet uudelleen. Lähetystransaktio tarkistaa yrityksen myös uusinnassa. Tilin deaktivointi, poistaminen ja istunnon peruminen antavat omat virhekoodinsa. |
| Androidin sovellustodiste | Kaikki kolme työntekijäreittiä edellyttävät sallitun sovelluksen todistetta. Testiajo luo tilapäiset synteettiset todisteet kahdelle eri sovellukselle. Väärä sovellus palauttaa `403 app_check_invalid`. Varmennuksen häiriö palauttaa 503:n. Aidon tokenin allekirjoitus, Play Integrity ja tabletin toiminta kuuluvat laitekokeeseen. |
| Raportin 365 vuorokautta täyttyy | Molemmat haut jättävät raportin pois määrähetkestä alkaen. Pysyvä tunnistemerkintä estää uudelleenluonnin myös fyysisen poiston jälkeen. Määräaika lasketaan ensimmäisestä Firestore-tallennuksesta mikrosekunnin tarkkuudella. |
| Vastaus tai määräajan viimeistely katkeaa | Alkuperäinen tallennus sisältää jo toistoneston ja väliaikaisen TTL-määräajan. Varmennettu uusinta viimeistelee tarkan määräajan. Toimiston lukuauditille lasketaan erillinen 12 kalenterikuukauden määräaika UTC-ajassa. Karkauspäivä päättyy seuraavan helmikuun viimeiseen päivään. |
| Ylläpitäjä myöntää tai sulkee jäsenyyden | Muutos ja rajattu audit valmistuvat samassa transaktiossa. Testiylläpidolla on prosessin sisäinen kutsu. Asiakasreitit ja tietokannan asiakassäännöt eivät anna sitä työntekijälle tai toimistolle. |
| Palautuksen eheys | Ylläpidon rajattu tarkistus yhdestä yrityksestä kirjoitustauon aikana etenee dokumenttiavaimella. Se löytää myös raportin, jolta puuttuu vastaanottoaika. Vertailu erikseen luotettuun palautusta edeltävään aineistoon tunnistaa kadonneen pysyvän tunnisteen. Selvitä poikkeama ennen lähetyksen avaamista. |
| Aikaraja ja lokit | Pyyntöbudjetti on 15 sekuntia. Ennen uutta tietokantakutsua ja ennen transaktion luovuttamista commitiin tarkistetaan jäljellä oleva aika. Jo lähetetyn commitin tulos voi jäädä epäselväksi. Tekninen tapahtuma kertoo operaation, turvallisen koodin ja turvahylkäyksen. Tavallisen lokin häiriö säilyttää hyväksytyn auditin ja vastauksen. |

Viiden turvahylkäyksen hälytys kymmenessä minuutissa todennetaan paikallisella tapahtumavirralla. Pilottiprojekti todentaa erikseen eri instanssien yhteisen mittarin, ilmoituksen perillemenon, IAM-oikeudet, indeksit, avainten jakelun, lokiviennit sekä Firestoren TTL-poiston ja oikean varmistuksen palautuksen. Aiemmin luotujen raporttien looginen vanheneminen toimii alkuperäisestä vastaanottoajasta. Vanhan aineiston fyysinen poistokäytäntö tarvitsee ennen käyttöönottoa tarkistetut TTL-kentät myös aiemmille auditmerkinnöille.

## Pilotin mitoituskoe

Aja `pnpm --filter @eky/work-report-relay test:pilot` erikseen nopean sarjan jälkeen. Koe käyttää samoja paikallisia emulaattoriportteja. Enimmäiskokoon täytettyjä 256 KiB:n raportteja on 1 000. Emulaattoriin alustetaan vuoden sisällä syntynyt historia ja viimeinen raportti lähetetään työntekijän reitillä. Toimiston testiasiakas tarkistaa pääsyn ja lukee sivut vähintään 1 250 ms:n aloitusvälein. Se tarkistaa jokaisen raportin sisällön ja järjestyksen sekä vertaa sivuja lukuauditiin ja pyyntölaskureihin. Toinen aineisto tarkistaa tavallisen haun kahdesti sekä 1 001 raportin tilanteen. Tulos mittaa pilviputken ja testiasiakkaan osuuden. Desktopin SQLite-tuonnin kesto ja yrityksen todellinen vuosimäärä tarkistetaan pilotissa.

[Pilvisopimus](../../docs/architecture/work-reports/cloud-relay.md) · [Yritysjäsenyys ja oikeudet](../../docs/architecture/work-reports/cloud-access-and-limits.md) · [Androidin lähetyskuittaus](../../docs/architecture/work-reports/android-delivery.md#pilvitallennus-ja-kuittaus)
