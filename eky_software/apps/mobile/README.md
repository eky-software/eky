# WR-01 Android

Avaa tämä kansio Android Studiossa Gradle-projektina. Paikallinen koe käyttää
JDK 21:tä ja Android SDK Platform 36:ta. Sovelluksen minimi-API on tässä
kokeessa 26. Gradle Wrapper tarkistaa jakelun tarkistussumman, ja projektissa
on riippuvuuksien lukitus sekä tarkistussummat.

## Käyttäjäpolku

Debug-sovelluksessa **EKY Työraportit – paikallinen koe** avaa **Omat
raportit** synteettisellä työntekijä- ja yrityssidonnalla. Valitse **Uusi
raportti**, täytä kohdetiedot, lisää tarvittavat kirjaukset tai kirjoita
**Viesti toimistolle**. Lomake tallentaa muutokset automaattisesti.
**Tallennettu laitteelle** näkyy Room-transaktion valmistuttua.
**Tarkista raportti** odottaa viimeistä tallennusta ja näyttää sisällön,
tunnisteen sekä tunneista ja tarvikkeista lasketun yhteenvedon.
Takaisin avaa saman luonnoksen muokkausta varten. Uudelleenkäynnistyksen
jälkeen luonnos löytyy **Omat raportit** -listalta.

Synteettisen sidonnan antava käynnistysaktiviteetti on debug-lähdesarjassa.
Raporttien ja niiden rivien auktoritatiivinen kopio on sovelluksen
yksityinen Room-tietokanta. Luonnoksen version tarkistus ja kaikkien
rivien korvaus kuuluvat yhteen transaktioon. Androidin pilvivarmistus ja
laitesiirto on poistettu käytöstä tämän sovelluksen tiedoille. Kokeen
palautumispolku on saman asennuksen uudelleenavaus.

## Paikalliset testit

`./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest`

Asenna debug- ja Android-testipaketti puhtaaseen, vain tähän kokeeseen
varattuun virtuaalitablettiin. Aja
`bash scripts/check-offline-tablet.sh emulator-PORT`. Tarvittaessa anna
Android SDK:n ADB:n polku `ADB`-ympäristömuuttujassa. Skripti asettaa
tabletin lentotilaan, sammuttaa Wi-Fin ja mobiilidatan ja tarkistaa
oletusverkon puuttumisen. Se testaa yhteiset kylppäri- ja viestiesimerkit
käyttöliittymän kautta, sulkee sovellusprosessin ja tarkistaa saman
tunnisteen kylmäkäynnistyksen jälkeen. Viimeinen vaihe tarkistaa myös
toisen työntekijän ja toisen yrityksen luonnoslistat.

## Samsung-pilotin asetukset

Samsung-koonti lukee yksityisen `pilot_firebase_config.xml`-tiedoston
sovellusjuuren Gitistä ohitetusta hakemistosta
`.eky-local/work-reports/android-pilot/res/values/`. Käytä
`app/src/samsungPilotDefaults/res/values/pilot_firebase_config.xml`-pohjaa.
Lisää Firebase- ja Google-asiakasasetusten lisäksi ylläpidon vahvistama
pilviyrityksen tunniste kenttään `pilot_expected_company_id`.

Ilman yksityistä tiedostoa koonti käyttää tyhjää pohjaa. Puuttuva tai
virheellinen yritystunniste estää pilotin kirjautumisen ja raporttien
avaamisen tallennetusta sidonnasta. Pilotin tunnisteen täytyy vastata
täsmälleen palvelimelta vahvistettua yritystä ja verkottomassa käytössä
aiemmin tallennettua sidontaa. Rajaa asetettu APK pilotin jakeluun, sillä
sen asiakasasetukset ovat luettavissa APK:sta.

## Paikallinen lähetysjono

Yhteenvedon **Lähetä** luo revisiotarkistetussa Room-transaktiossa yhden
jonorivin, joka samalla lukitsee raportin muokkaukselta. Jono säilyttää
raportin tunnisteen ja alkuperäiset lähetyksen UTF-8-tavut. Saman revision
uusi lähetys löytää saman lukon. Vanhentunut yhteenveto pyytää avaamaan
uusimman tallennetun sisällön.

**Omat raportit** ja lukitun raportin yhteenveto näyttävät Roomiin tallennetun
toimitustilan. **Lähetys vaatii toimia** kertoo seuraavan toimen tallennetun
virhesyyn perusteella. Raportti pysyy lukittuna selvityksen ajan. Aiemmin
vahvistetun työntekijä- ja yrityssidonnan raportit näkyvät vain samalla
sidonnalla. **Vastaanotettu pilveen** näkyy, kun kuittaus on tallennettu
Roomiin.

Samsung-pilotissa aiemmin verkossa vahvistetun tilin omat raportit avautuvat
myös verkottoman kylmäkäynnistyksen jälkeen. Jos viimeisin vahvistus salli
lähettämisen, **Lähetä** lukitsee raportin paikalliseen jonoon myös verkotta.
Pilveen lähettämistä varten valitse **Tili** ja **Tarkista raporttioikeus**
verkkoyhteydellä. Uloskirjautumisen, tilin vaihdon tai palvelimen hylkäämän
sidonnan jälkeen raportit tulevat taas näkyviin saman tilin ja yrityksen
uuden verkkovahvistuksen jälkeen.

Roomin skeema 2 lisää jonotaulun. Skeema 3 lisää jonon aikaperustan.
Raporttien ja kuittausten tiedot säilyvät migraatiossa. Lähetysten 7 sekunnin
aloitusväli, raportin uusintaviive ja yrityksen Retry-After käyttävät laitteen
käynnistyksen aikana mitattua kulunutta aikaa. Useampi UID jakaa saman
yrityksen Retry-After-odotuksen. Prosessin uudelleenavaus jatkaa samalla
aikaperustalla. Laitteen uudelleenkäynnistyksen jälkeen odotus jatkuu
viimeisestä tallennetusta aikapisteestä. Jos skeeman 2 jonossa oli vanhoja
seinäkelloon sidottuja aikoja, ensimmäinen lähetyskäsittely käyttää niille
varovaisesti täysiä, rajattuja odotuksia.

Paikallisen relekokeen lähetys käynnistetään debug-instrumentoinnissa
synteettisellä, releeltä vahvistetulla sidonnalla. Androidin debug-sovitin
käyttää ADB:n loopback-kytkentää ja releen demoemulaattoria. Kuittaus
tarkistetaan ja tallennetaan samassa transaktiossa vastaanotettu-tilan kanssa.
Kokeessa ensimmäinen vastaanottokuittaus jätetään tallentamatta ja sama
jäädytetty raportti lähetetään uudelleen sovellusprosessin sulkemisen jälkeen.
Pilven Auth/App Check kuuluu erilliseen hyväksyntään.

### WR-02:n paikallinen taustakoe

Vain debug-koonnissa WorkManager ajastaa yhteyttä vaativan työn paikallisella
jonotunnisteella. Ajo ottaa käyttöön yksityisen synteettisen istunnon
instrumentoinnissa. Istuntoon hyväksytään vain kiinteän demoemulaattorin
tunnus ja ajokohtainen todistus. Istunto voi jatkua sovellusprosessin
päätyttyä, ja testiajo poistaa sen siivouksessa. Room ja WorkManager eivät
tallenna istunnon tokenia tai todistetta. Omat raportit sovittaa odottavat työt
ajastukseen, kun tähän istuntoon sidottu aktiviteetti avataan tai
palautetaan näkyviin.

Taustakoe lukitsee raportin verkotta, vie sovelluksen taustalle ja palauttaa
virtuaalitabletin yhteyden. Paikallinen rele tallentaa raportin ennen
ensimmäisen kuittauksen katkaisua. Android käynnistää uuden lähetysyrityksen
sovellusprosessin päätyttyä. Roomiin tallennettua tunnistetta, lähetystavuja ja
alkuperäistä vastaanottoaikaa verrataan releeseen. Käytä tähän vain omaa
kertakäyttöistä virtuaalitablettia ja paikallista demoemulaattoria.

Jonon paikalliset kohdekokeet voi ajaa asennetuilla debug- ja testipaketeilla
ilman relettä. Vaihda sarjanumero omalle virtuaalitabletille.

```bash
adb -s emulator-PORT shell am instrument -w \
  -e class fi.eky.workreports.ui.DraftSubmissionRevisionTest,fi.eky.workreports.data.remote.DebugReceiptDeliveryTest,fi.eky.workreports.data.local.OutboxElapsedClockTest \
  fi.eky.workreports.offline.test/androidx.test.runner.AndroidJUnitRunner
```

Kuittauskoe syöttää HTTP-vastaukset debug-sovittimelle ja tarkistaa tuloksen
Roomista. Kellokoe käyttää virtuaalista kelloa ja avaa tietokannan uudelleen.
