# Pilven työraporttihaun vastaus, sivutus ja virheet

**Hakuvastauksen, sivutuksen ja virhepalautteen perusmalli hyväksytty
16.11.2026.** Toimiston ja työntekijän sivuhaku on toteutettu
[paikallisessa pilvivälityskokeessa](../../../apps/work-report-relay/README.md).
Desktopin ja Androidin vastaanotto todennetaan niiden omissa toteutuspaloissa.
Hyväksytty [vastaanottomalli](reception.md)
aloittaa jokaisen manuaalisen haun alusta ilman pysyvää kursoria ja
pysähtyy ensimmäiseen virheelliseen tai ristiriitaiseen raporttiin.
Jo vahvistetut paikalliset tuonnit säilyvät.

Hyväksytty perusmalli erottaa alkuperäisen raportin, palvelimen
vahvistamat lähde- ja vastaanottotiedot sekä sivutuksen jatkotiedon.
Yksi painallus hakee erät automaattisesti, enintään 20 raporttia erässä.
Tämä on erillinen tekninen eräkoko: desktop-listan valinta säilyy
laskutuksen mukaisena 5 / 20 / 50 / 100, oletus 20.
Myös virheluokkien mukaiset käyttäjätoimet ja näkyviin jäävä osittaisen
tuloksen palaute on hyväksytty.

[Kenttä-, tunti-, määrä-, rivi- ja kokorajat](validation-and-limits.md) on hyväksytty.
V1-kuoren kentät ja rajatun vastaanoton virheluokat on koottu [pilvihaun eheyssopimukseen](cloud-read-integrity.md). Kursorin suojaustapa hyväksyttiin kohdassa 2. Myös koko kierroksen turvarajat on
hyväksytty; niiden mitoitus ja toteutuminen todennetaan ennen pilottia.
Desktopin [paikallinen API](local-api.md) ja [käynnistyslupa](fetch-start-admission.md)
ovat edenneet hyväksytyiksi sopimuksiksi. [Sivutuksen käytös ja
rajattu vastaanotto](cloud-read-integrity.md#hyväksytty-sivutuksen-käytös-ja-rajattu-vastaanotto)
on tarkennettu ja hyväksytty. Myös cursor-otsake, HMAC-suoja ja sen
elinkaari on hyväksytty kohdan 2 mukana. Metadatarajat ja vastaanoton
v1-tarkistukset hyväksyttiin yhteisessä siirtosopimuksessa kohdassa 3.
[Diagnostiikka ja testaus](quality-and-testing.md) tehdään jokaisen
toteutuspalan rinnalla. Mobiilin lähetys- ja omien raporttien
lukurajapinnat on [hyväksytty kohdassa 3](android-delivery.md).

## Pyyntö ja luottamusraja

Ehdotettu reitti on `GET /v1/office/work-reports`.
Ensimmäinen pyyntö ei sisällä kursoria. Jatkopyynnön ainoa sivutustieto
on palvelimen palauttama cursor. [Hyväksytty siirtopaikka](cloud-read-integrity.md#jatkosivun-pyyntö-ja-lokiraja)
on `X-Eky-Work-Report-Cursor`-otsake ilman query-parametreja.
Tämä tarkentaa aiempaa parametrikuvausta ja välttää normaalin cursorin
sijoittamisen pyyntö-URL:iin. Ensiversioon ei ehdoteta asiakkaan valitsemaa
järjestystä, aikasuodatinta tai sivukokoa.

Jokainen sivupyyntö vahvistaa Firebase-istunnon, aktiivisen jäsenyyden
ja toimiston raporttien lukuoikeuden.
[Hyväksytty ensiversio](app-check.md#desktopin-hyväksytty-ensiversio)
ei vaadi toimiston lukureitillä App Check -tokenia.
Istunnon peruminen ja käyttörajat tarkistetaan sovitun suojausmallin mukaan.
Yritys tulee palvelimen vahvistamasta kontekstista. Cursor ei valitse
yritystä eikä anna oikeutta lukea raportteja. Eri käyttäjän tai yrityksen
kursori hylätään myös silloin, kun sen muoto tai eheysvarmenne on kelvollinen.

Desktopin pilviadapteri käyttää ennalta määriteltyä HTTPS-palvelua.
Vastaus ei sisällä seurattavaa seuraavan sivun URL:ia, Firestore-polkua
tai asiakkaan suorittamaa kyselyä. Jatkokursori lähetetään aina samaan
hyväksyttyyn reittiin. Tunnisteita, tokeneita tai raportteja ei välitetä
vieraaseen osoitteeseen uudelleenohjauksen perusteella.
Firebase ID-token kulkee Authorization-otsakkeessa, ei URL:ssa.
Desktop ei lähetä App Check -tokenia ensiversion toimistohakuun.

Onnistunut vastaus on HTTP 200 ja rajattu UTF-8-JSON
(`Content-Type: application/json`). Raporttivastauksen ja sen virheiden
välimuistitus estetään `Cache-Control: no-store` -säännöllä.
Pilviadapteri tarkistaa vastauksen tyypin, rajat ja rakenteen ennen tuontia.
Se ei palauta raakaa pilvivastausta rendererille.

Pilvifunktion palvelinkirjasto ohittaa Firestoren Security Rules -säännöt:
Functionsissa tehtävä yritys- ja oikeustarkistus sekä palveluidentiteetin
IAM-rajaus ovat siksi erillisiä vaatimuksia.
[Firebase: palvelinkirjastojen oikeudet](https://firebase.google.com/docs/firestore/security/rules-conditions)

## Onnistunut hakuvastaus

| V1-kenttä | Merkitys |
| --- | --- |
| `responseVersion` | Hakuvastauksen versionumero. Erillinen raportin sisältöversiosta. |
| `source.environmentId` | Palvelimen määrittämä lähdeympäristön tunniste. Desktop vertaa sitä ennalta vahvistettuun ympäristöön. |
| `source.cloudCompanyId` | Palvelimen vahvistama pilviyritys. Desktop vertaa sitä aktiivisen työtilan sidontaan; arvo ei valitse paikallista yritystä. |
| `items` | Nousevassa siirtojärjestyksessä olevat kokonaiset raportit. Hyväksytty enimmäiserä on 20 raporttia. |
| `items[].report` | Muuttumaton, lähetyksessä hyväksytty raportti: oma `schemaVersion`, `reportId` ja sisältö. |
| `items[].receipt.submittedByUid` | Pilven lähetyksessä varmentama alkuperäinen lähettäjä. Ei nykyisen hakijan tunniste eikä näyttönimi. |
| `items[].receipt.cloudReceivedAt` | Ensimmäisen pysyvän pilvitallennuksen palvelinaika. Säilyy samana lähetyksen ja haun uusinnassa. |
| `nextCursor` | Palvelimen tuottama jatkomerkkijono tai `null`, kun tällä kierroksella ei tarvita jatkopyyntöä. |

Alkuperäinen raportti kulkee kokonaisena; desktop ei hae ensin pelkkiä
otsikoita ja sitten jokaista raporttia erikseen. Toimiston työversio,
Toimiston lisätiedot ja paikallinen käsittelytila eivät kuulu vastaukseen.
Yhteenveto lasketaan riveistä nykyisen suunnitelman mukaan.
Ensiversion hakuvastaukseen ei tarvita lähettäjän sähköpostia, profiilikuvaa
tai vaihtuvaa näyttönimeä. Hyväksytty authorName kulkee alkuperäisen report-sisällössä itse
ilmoitettuna nimenä. Se on erillinen submittedByUid-tunnisteesta eikä
vaihtuva Google-profiilin näyttönimi.

### Synteettinen esimerkki

Viimeinen sivu sisältää [kolmen päivän kylppäriraportin](cloud-relay.md#json-esimerkki-monipäiväisestä-raportista) sellaisena kuin työntekijä sen lähetti. Vastaanottotiedot vastaavat Androidin saamaa [lähetyskuittausta](android-delivery.md#pilvitallennus-ja-kuittaus).

```json
{
  "responseVersion": 1,
  "source": {
    "environmentId": "example-environment",
    "cloudCompanyId": "example-company"
  },
  "items": [
    {
      "report": {
        "schemaVersion": 1,
        "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
        "authorName": "Esimerkkitekijä",
        "title": "Kylppärityö Esimerkkikuja 12 A 1",
        "site": {
          "name": "Asunto A 1, kylpyhuone",
          "address": "Esimerkkikuja 12 A 1",
          "organizationName": "Asunto Oy Mallipiha"
        },
        "entries": [
          {
            "workDate": "2026-01-12",
            "description": "Pohjatyöt ja lattian tasoitus",
            "workHoursHundredths": 400,
            "materials": [
              { "name": "Tasoitelaasti", "quantityHundredths": 500, "unit": "kg" },
              { "name": "Suojamuovi", "quantityHundredths": 300, "unit": "m" }
            ]
          },
          {
            "workDate": "2026-01-13",
            "description": "Vedeneristys",
            "workHoursHundredths": 800,
            "materials": [
              { "name": "Vedeneriste", "quantityHundredths": 450, "unit": "l" },
              { "name": "Suojamuovi", "quantityHundredths": 200, "unit": "m" }
            ]
          },
          {
            "workDate": "2026-01-14",
            "description": "Laatoitus",
            "workHoursHundredths": 800,
            "materials": [
              { "name": "Kiinnityslaasti", "quantityHundredths": 1000, "unit": "kg" }
            ]
          }
        ],
        "officeMessage": "Asiakas toimitti laatat itse.\nSovittiin, että ylimääräiset laatat jätetään asiakkaalle."
      },
      "receipt": {
        "submittedByUid": "example-worker",
        "cloudReceivedAt": "2026-11-16T08:30:00.123456Z"
      }
    }
  ],
  "nextCursor": null
}
```

Erillinen vähimmäissisällön esimerkki on alla. Sen oma raporttitunniste erottaa viestiraportin kylppäriraportista. Pilviluku palauttaa tämänkin raportin kokonaisena oman vastaanottotietonsa kanssa. [Lähetyksen vähimmäistiedot](module-and-desktop.md#lähetyksen-vähimmäistiedot)

```json
{
  "schemaVersion": 1,
  "reportId": "4160b67e-709b-4616-a752-c9959077301a",
  "title": "Ilmoitus työn valmistumisesta",
  "site": {
    "name": "Esimerkkikohde B"
  },
  "entries": [],
  "officeMessage": "Työ on valmis. Asiakas toimitti laatat itse."
}
```

Tyhjä onnistunut haku käyttää samaa `responseVersion`- ja `source`-rakennetta:
`items: []` ja `nextCursor: null`. Tyhjä tulos ei ole HTTP 404.
Tuntematon vastausversio estää koko sivun tuonnin; tuntematon raportin
sisältöversio pysäyttää kyseisen raportin kohdalla. Versioita tai kenttiä
ei pudoteta hiljaisesti muunnoksessa.

### Aikaleima ja alkuperäisen vertailu

Hyväksytty siirtomuoto on UTC-aika, jossa on aina kuusi desimaalia ja
`Z`-pääte, kuten esimerkissä. Se säilyttää Firestoreen tallennetun ajan
mikrosekuntitarkkuuden. Cursorin avain tehdään tallennetusta aikaleimasta
täydellä tarkkuudella, ei käyttöliittymän ajasta tai millisekunteihin
pyöristetystä `Date`-muunnoksesta.
[Firebase: tallennettujen aikaleimojen tarkkuus](https://firebase.google.com/docs/firestore/manage-data/data-types)

Ympäristö, pilviyritys, lähettäjä ja alkuperäinen vastaanottoaika
tallennetaan alkuperäisen rinnalle erillisinä varmennettuina lähdetietoina.
Vastaanoton vertailu käyttää niitä sekä versionoitua raporttisisältöä.
Vastaanottoaikaa ei muodosteta uudelleen haettaessa.
[V1-aikaleiman validointi](cloud-read-integrity.md#vastauskuori-aikaleima-ja-turvallinen-jäsentäminen) ja [rakenteellinen vertailu](cloud-read-integrity.md#järjestys-ja-alkuperäisen-vertailu) ohjaavat sovittimia. Käyttöliittymä voi näyttää ajan paikallisessa muodossa.

## Hyväksytty sivutusmalli ja sen tekniset tarkennukset

Yksi Hae raportit -painallus käynnistää sivujen automaattisen hakemisen.
Hyväksytty enimmäiserä on **20 kokonaista raporttia**, minkä lisäksi
vastausta rajataan tavuina. Tämä eräkoko ei muuta paikallisen raporttilistan
Rivejä sivulla -valintaa.

Palvelin järjestää raportit nousevasti avainparilla
`(cloudReceivedAt, reportId)`. Jatkokysely alkaa viimeisen palautetun
avainparin jälkeen. Raporttitunniste erottaa yhtä aikaa saapuneet raportit;
offset-sivutusta tai pelkkää viimeistä aikaleimaa ei käytetä.
Firestore tukee usean kentän hakukursoreita.
[Firebase: sivutus ja usean kentän kursori](https://firebase.google.com/docs/firestore/query-data/query-cursors)

### Cursorin rajat

- Palvelin tuottaa rajatun ja eheysvarmennetun merkkijonon.
  [Hyväksytty kursorisopimus](cloud-read-integrity.md#kursorin-eheys-sidonta-ja-elinkaari)
  määrää HMAC-SHA-256:n, 512 ASCII-merkin katon, 16 minuutin muuttumattoman
  määräajan ja Secret Manager -avainkierron. Suunnitteluhyväksyntä
  ei hyväksy uutta riippuvuutta tai korvaa toteutuksen näyttöä.
- Cursor sitoo ympäristön, vahvistetun pilviyrityksen, hakijan tunnisteen,
  reitin ja järjestysversion sekä viimeisen palautetun avainparin.
  Vanhentunut tai kontekstiin sopimaton cursor hylätään.
- Avainarvot säilyvät cursorissa, joten jatko ei edellytä edellisen
  dokumentin olemassaoloa: se voi poistua säilytysajan päättyessä.
- Desktop käsittelee cursoria läpinäkymättömänä jatkotietona.
  Se ei pura tai rakenna sitä raportista eikä vertaa cursorimerkkijonoja
  aakkosjärjestyksessä. Eteneminen tarkistetaan raporttien avainpareista.
- Cursor on ajokohtainen eikä kuulu SQLiteen tai varmuuskopioon.
  Se ei ole käyttöoikeustoken. Base64-koodaus tai MAC-varmenne ei salaa
  sisältöä, joten raaka cursor ja sitä sisältävä URL eivät kuulu lokeihin.
  Myös pilvialustan pyyntölokien käsittely on tarkistettava ennen pilottia.

### Sivun loppu ja kokorajat

1. Palvelin lukee korkeintaan sovitun raporttimäärän.
   Ensiversiossa ei tarvita erillistä kokonaismääräkyselyä tai
   ylimääräisen raportin ennakkolukua.
2. Raportit validoidaan ja lisätään vastaukseen järjestyksessä.
   Tavuraja koskee koko sarjallistettua vastausta, myös lähdetietoja ja cursoria.
3. Jos seuraava raportti ei mahdu jo täyttyvälle sivulle, palautetaan
   siihen asti mahtunut yhtenäinen alkuosa. Cursor viittaa viimeiseen
   **palautettuun** raporttiin; pois jäänyt raportti haetaan seuraavaksi.
4. Jos ensimmäinen raportti ei mahdu yksinäänkään, palautetaan pysäyttävä
   palvelimen aineistovirhe. Raporttia ei ohiteta eikä palauteta tyhjää
   onnistumista. Lähetyksessä hyväksyttävän enimmäisraportin on mahduttava
   hakuvastaukseen lähdetietoineen ja tarvittavine jatkotietoineen.
5. Täysi erä tai tavurajan vuoksi katkaistu erä saa `nextCursor`-arvon.
   Se tarkoittaa jatkokyselyn tarvetta, ei lupausta lisäraportista.
   Tasajaollinen määrä voi päättyä yhteen tyhjään viimeiseen sivuun.
6. Kun kyselyn loppu on todettu, palautetaan `nextCursor: null`.
   Lyhyt sivu ei yksin tarkoita loppua. Tyhjä sivu yhdessä ei-null-cursorin
   kanssa on tässä sopimuksessa virhe.
7. Desktop aloittaa seuraavan sivun vasta nykyisen sivun onnistuneen
   paikallisen käsittelyn jälkeen. Virhe päättää kierroksen; seuraava
   manuaalinen haku alkaa hyväksytyn päätöksen mukaisesti alusta.

Raportin ja vastauksen [tavurajat, rivimäärät ja tekstirajat](validation-and-limits.md)
on hyväksytty. Myös [haun aika- ja määrärajat](#hyväksytyt-haun-aika--ja-määrärajat)
on hyväksytty 17.11.2026. Cursorin pituus ja
voimassaolo on myös [hyväksytty kohdassa 2](cloud-read-integrity.md).
Palvelimen [käyttörajat ja desktopin tahdistus](cloud-access-and-limits.md#palvelimen-käyttörajat) on hyväksytty.
Myös desktop rajoittaa vastaanotettavia tavuja ennen koko bodyn lukemista.
Koko kierroksen rajan pitää kattaa suunniteltu säilytysajan normaali aineisto.
Jos terve aineisto ylittää rajan, pelkkä alusta uusiminen ei auta:
mitoitus tai hakumalli pitää arvioida uudelleen ennen käytön jatkamista.

Haku valmistuu, kun kyseisen kierroksen sivutus päättyy sovituissa
rajoissa. Haun aikana saapuva raportti voi löytyä samalla tai seuraavalla
kierroksella. Ennen omaa sivuaan poistettu raportti voi jäädä hakematta.
Pilven poisto ei muuta jo tuotuja paikallisia raportteja.
Käyttöliittymä näyttää [haun aikana päivittyvän uusien raporttien määrän](#haun-aikana-näkyvä-raporttimäärä),
ei perusteetonta valmistumisprosenttia tai vielä tuntematonta jonon kokonaismäärää.

### Hyväksytyt haun aika- ja määrärajat

**Hyväksytty 17.11.2026.** Lähtömitoitus on yhden yrityksen muutama
sata säilytettävää raporttia. Luvut ovat EKYn desktopin turvarajoja,
eivät Firebase-kiintiöitä tai mitattuja suorituskykylupauksia. Hyväksytyt 20 raportin / 1 MiB:n
sivurajat ja 256 KiB:n raporttiraja säilyvät.

| Rajattava asia | Hyväksytty raja |
| --- | --- |
| Yhden sivun kokonaisyritys | Enintään 30 sekuntia auth-sovittimen odotuksesta koko vastausbodyn vastaanottoon; mahdollinen tokenin uusinta ja saman sivun yksi valtuutettu uusintakutsu sisältyvät samaan aikaan. |
| Koko hakukierros | Enintään 15 minuuttia paikallisen operaation käynnistyksestä. Myös validointi, toistojen vertailu ja tallennus kuluttavat aikaa. |
| Käsiteltävät raportit | Enintään 1 000 raporttia kierroksessa, myös jo vastaanotetuiksi todettavat alkuperäiset. Tämä ei ole uusien raporttien laskurin raja. |
| Pilven sivupyyntöyritykset | Enintään 400 toimiston GET-yritystä kierroksessa. Myös epäonnistunut yritys, sallittu 401-uusinta ja mahdollinen tyhjä loppusivu kuluttavat budjettia. |

Aikarajat katkaisevat odottamisen ja estävät seuraavat työt; niitä ei
pidetä lupauksena, että keskeneräisen paikallisen transaktion tulos
voidaan unohtaa täsmälleen määrähetkellä.
[Vastaanoton pysäytysraja](reception.md#perumisen-ja-aikarajan-tarkennus)
omistaa keskeneräisen tallennuksen selvityksen.
Seuraavan sivun budjettia ei kasvateta verkkokatkosta tai tokenin uusinnasta.
Kierroksen määräaika rajaa myös yksittäisen sivun jäljellä olevaa aikaa.

Jokainen pilvisivun vastaus rajataan enintään 1 MiB:iin jo lukemisen
aikana, myös virhetilanteessa. Erillistä pienempää
kokonaistavukattoa ei lisätä: 400 vastausta antaa enintään 400 MiB:n body-budjetin
näille GET-yrityksille. Tämä ei sisällä HTTP/TLS-otsakkeita tai erillistä
Auth-liikennettä eikä tarkoita muistiin kerralla ladattavaa määrää.
Sivut käsitellään peräkkäin; parserin ja ajonaikaisten olioiden
muistibudjetti mitoitetaan erikseen.

Esimerkkimitoitus:
- 500 pientä raporttia tarvitsee 25 täyttä sivua ja nykyisen
  sivutusmallin mukaan mahdollisesti yhden tyhjän loppusivun.
- Neljä 256 KiB:n raporttia ei mahdu 1 MiB:n sivulle metatietoineen.
  Jos sivulle mahtuu kolme enimmäiskokoista raporttia, 500 raporttia
  tarvitsee 167 sisältösivua. Lopullinen mitoitus varmistetaan
  hyväksytyllä metatietomuodolla sekä hitaalla synteettisellä aineistolla.

Täsmälleen rajan saavuttaminen ei yksin tee hausta epäonnistunutta.
Jos 1 000 raportin jälkeen on cursor, sallitaan jäljellä olevan aika-
ja pyyntöbudjetin rajoissa jatkosivun lukeminen lopun selvittämiseksi:
tyhjä sivu ja null-cursor päättävät haun onnistuneesti. Ei-tyhjä sivu
pysäyttää haun ennen 1 001. raportin käsittelyä. Jos raja osuu sivun
sisään, enintään rajaan asti jo vahvistetut raporttitransaktiot säilyvät;
ylimenevää raporttia tai myöhempiä ei käsitellä.
Vastaavasti viimeinen sallittu pyyntö saa päättää kierroksen normaalisti,
jos sen vastaus ja paikallinen käsittely todistavat lopun.
Jos lopun varmistaminen vaatisi uuden budjetin ylittävän työn,
tulos on `fetch_limit_reached`, ei onnistuminen.

**Pilotin mitoitustarkistus.** Arvioi yhden yrityksen 365 vuorokauden raporttimäärä ja mittaa edustavalla synteettisellä aineistolla koko haun kesto ja sivupyyntöjen määrä. Mukana ovat jo tuodut raportit. Tarkista myös rajatapaukset 1 000 ja 1 001 raportilla muiden budjettien salliessa. Täsmälleen 1 000 raportin aineistolla haku voi valmistua normaalisti. Jos raportteja on 1 001, uusin jää saavuttamatta myös seuraavalla alusta alkavalla haulla niin kauan kuin aiemmat 1 000 ovat mukana. Arvioi mitoitus tai hakumalli uudelleen, jos ennakoitu vuosimäärä tai mitattu haku lähestyy rajoja.
Rajoja ei voi nostaa rendererin tai pilvivastauksen antamalla arvolla.

Desktopin oman hakukierroksen lisäksi Functions valvoo [hyväksyttyjä käyttörajoja](cloud-access-and-limits.md#palvelimen-käyttörajat) kaikille asiakkaille. Hajautetun rajoituksen toiminta todennetaan käyttöönotossa.

### Puuttuva järjestyskenttä ja palvelimen aineistovirhe

Firestore `orderBy` jättää järjestyskenttää vailla olevat dokumentit
kyselystä pois. Siksi lähetys tallentaa raporttitunnisteen, varmentamansa
lähettäjän ja vastaanottoajan samassa pysyvässä kirjoituksessa; kaikki
sallitut kirjoitus- ja ylläpitopolut säilyttävät tämän invariantin.
Dokumenttiavain ja raportin `reportId` tarkistetaan vastaaviksi.
[Firebase: järjestyskentän olemassaolo](https://firebase.google.com/docs/firestore/query-data/order-limit-data)

Rajattu järjestyskysely ei yksin tarkista koko aineiston eheyttä.
Ennen pilottia suunnitellaan rajattu hallinnollinen eheystarkistus ja
pysäyttävän aineistovirheen selvitysmenettely.
Puutteellista aineistoa ei tehdä näkymättömäksi ”ei uusia raportteja”
-tulkinnalla, eikä raportteja korjata hiljaisesti desktopissa.

Jos Functions havaitsee palautettavan sivun aineistossa virheen ennen
vastauksen lähettämistä, **koko kyseinen sivupyyntö epäonnistuu**.
Sen ehjiäkään raportteja ei tuoda tällä pyynnöllä, mutta aiempien sivujen
pysyvät tuonnit säilyvät. Ei osittaista HTTP-onnistumista eikä virheen
yli jatkavaa cursoria. Jos virhe huomataan vasta desktopin raporttikohtaisessa
validoinnissa tai alkuperäisen vertailussa, aiemmat saman sivun vahvistetut
tuonnitkin säilyvät vastaanoton transaktiosäännön mukaisesti.

## Virheet ja käyttäjän seuraava toimi

Virheet erotellaan kolmeen lähteeseen:

- **Pilven HTTP-virhe:** Functions ei pysty palauttamaan kelvollista sivua.
- **Desktopin sopimusvirhe:** vastaanotettu sivu tai raportti ei vastaa tuettua sopimusta.
- **Desktopin paikallinen virhe:** kelvollinen pilvialkuperäinen on ristiriidassa paikallisen alkuperäisen kanssa tai paikallinen tallennus estyy.

Office-GET ei tiedä, mitä SQLiteen on aiemmin tallennettu.
Paikallinen alkuperäisristiriita ei siksi ole sen HTTP 409 -vastaus.
Mobiilin POST-lähetyksen sisältöristiriita on erillinen käyttötapaus.

Ehdotettu pilven virherakenne esimerkiksi HTTP 503 -vastauksessa:

```json
{
  "responseVersion": 1,
  "error": {
    "code": "service_unavailable",
    "message": "The report service is temporarily unavailable."
  }
}
```

`code` kuuluu rajattuun kieliriippumattomaan arvojoukkoon.
`message` on palvelimen turvallinen vakiofallback, ei raaka poikkeus.
Käyttöliittymän suomennos ja toimenpide tulevat koodin perusteella
paikallisesta i18n-rakenteesta. Englanninkielisestä viestistä ei päätellä koodia.

| Lähde ja ehdotettu koodi | HTTP | Suomenkielinen palaute ja toiminta |
| --- | --- | --- |
| Pilvi: `unauthorized` | 401 | ”Pilvikirjautuminen on vanhentunut. Kirjaudu uudelleen hakeaksesi raportit.” Näytetään, jos istuntosovitin ei pysty uusimaan istuntoa sovitulla tavalla. Paikallisia raportteja voi edelleen käyttää. |
| Pilvi: `session_revoked` | 401 | ”Pilvi-istunto on peruttu. Kirjaudu uudelleen.” Ei vanhan istunnon automaattista uusintaa. |
| Pilvi: `user_disabled` / `user_unavailable` | 401 | ”Tili ei ole käytettävissä. Ota yhteys ylläpitäjään.” Säilytä paikalliset raportit, pysäytä pilvioperaatio. |
| Pilvi: `forbidden` | 403 | ”Tällä tilillä ei ole oikeutta hakea tämän yrityksen raportteja. Ota yhteys ylläpitäjään.” Ei automaattista kirjautumissilmukkaa eikä tietoa toisesta yrityksestä. |
| Pilvi: `invalid_cursor` | 400 | ”Haun jatkaminen ei onnistunut. Aloita haku uudelleen.” Sama toistuva virhe ohjataan ylläpidon selvitykseen. [Hyväksytty tilasopimus](cloud-read-integrity.md#virheiden-näkyvyys-ja-tuleva-näyttö) säilyttää tämän erillisellä paikallisella `WR_FETCH_CURSOR_INVALID`-syyllä. |
| Pilvi: `invalid_request` | 400 | ”Raporttien hakupyyntöä ei voitu käsitellä. Jos ongelma toistuu, ota yhteys ylläpitäjään.” Ei pyyntöparametrien raakaa palautusta. |
| Pilvi: `rate_limited` | 429 | ”Raportteja haettiin liian usein. Odota hetki ja yritä uudelleen.” Palvelimen rajattu ja validoitu `Retry-After` voidaan näyttää odotusaikana. |
| Pilvi: `service_unavailable` / `internal_error` | 503 / 500 | ”Raporttipalvelussa on häiriö. Yritä myöhemmin uudelleen.” |
| Pilvi: `stored_report_invalid` | 500 | ”Pilvessä olevan raportin tietoja ei voitu käsitellä. Haku pysähtyi. Ota yhteys ylläpitäjään.” Sisältää myös raportin, joka ei mahdu yksin hyväksyttyyn vastausrajaan; tämä ei ole GET-pyynnön 413-virhe. |
| Desktop: `network_unavailable` / `request_timeout` | Ei pilven vastausta | ”Yhteys raporttipalveluun katkesi. Tarkista verkkoyhteys ja yritä uudelleen.” |
| Desktop: `unsupported_response_version` / `unsupported_report_version` | Ei omaa pilvi-HTTP-koodia | ”Tämä EKY-versio ei tue saatua raporttimuotoa. Tarkista päivitykset tai ota yhteys ylläpitäjään.” |
| Desktop: `invalid_response` / `invalid_report` / `pagination_invalid` | Ei omaa pilvi-HTTP-koodia | ”Raporttipalvelun tietoja ei voitu käsitellä turvallisesti. Haku pysähtyi. Ota yhteys ylläpitäjään.” |
| Desktop: `source_mismatch` | Ei omaa pilvi-HTTP-koodia | ”Pilviyhteys ei vastaa tätä yritystyötilaa. Haku pysähtyi. Ota yhteys ylläpitäjään.” Vieraan yrityksen tietoja ei näytetä. |
| Desktop: `original_conflict` | Ei omaa pilvi-HTTP-koodia | ”Raportti poikkeaa aiemmin vastaanotetusta alkuperäisestä. Haku pysähtyi; aiemmat tiedot säilyivät. Ota yhteys ylläpitäjään.” |
| Desktop: `local_save_failed` | Ei omaa pilvi-HTTP-koodia | ”Raportin tallentaminen tähän työtilaan ei onnistunut. Haku pysähtyi.” Toimenpide tarkentuu turvallisesti tunnistetun syyn mukaan. Epäselvä tallennustulos selvitetään erikseen. |
| Desktop: `fetch_limit_reached` | Ei omaa pilvi-HTTP-koodia | ”Raporttihaku saavutti turvarajan ja keskeytyi. Jos tämä toistuu, ota yhteys ylläpitäjään.” Haku ei ole valmis. |

Pakollisen [pilvihaun lukumerkinnän](quality-and-testing.md#toimiston-pilvihaun-lukuaudit)
epäonnistunut tai epäselvä tallennus käsitellään yllä olevana
`503 service_unavailable` -virheenä ennen raporttisivun luovutusta.

Tuntematon virhekoodi, katkennut JSON, HTML-virhesivu tai muu alustan
virhevastaus saa turvallisen yleisviestin. Tuntematonta `message`-arvoa
tai raakaa vastausbodya ei näytetä. HTTP-virhettä ei muuteta tyhjäksi
onnistumiseksi. Luotettavasti tunnistettu tila voi ohjata toimintaa,
mutta tuntematon 403 ei yksin tarkoita juuri App Check -virhettä.

**Hyväksytty uusintamalli 17.11.2026:** verkkovirhe, sivuyrityksen
aikakatkaisu, 429 tai 5xx päättää hakukierroksen näkyvästi. Ensiversio
ei tee näihin automaattista sivun uusintaa tai taustalla alusta alkavaa
hakua. Käyttäjän uusi manuaalinen yritys aloittaa hyväksytysti alusta.
Palvelimen käyttörajoitus pätee myös uuteen painallukseen.

Normaali ID-tokenin ennakoiva uusiminen kuuluu istuntosovittimelle.
401-vastaus ei yksin todista tokenin vanhentumista: syy voi olla myös
peruminen tai muu tunnistusvirhe. Sovitin saa kerran
kierroksen aikana yrittää istunnon uusimista ja saman sivun yhtä
uusintaa vain uusittavassa tunnistusvirheessä. Peruttu istunto, deaktivoitu tai poistettu tili ja väärä konteksti estävät tämän uusinnan. Molemmat GET-yritykset kuluttavat
pyyntöbudjettia; uusinta ei nollaa sivuyrityksen määräaikaa.
HTTP- tai SDK-kirjaston mahdolliset sisäiset uusinnat eivät saa ohittaa
näitä laskureita tai käynnistää lisäyrityksiä tämän sopimuksen ulkopuolella.
Uusittu istunto, aktiivinen työtila ja käyttäjä vahvistetaan ennen
uusintapyyntöä. Toinen 401 tai epäonnistunut uusinta päättää kierroksen.
Tilapäinen auth-palvelun häiriö ei yksin poista säilytettyä istuntoa.

403, poistunut oikeus, ristiriita, aineistovirhe ja tuntematon tai
rikkoutunut vastaus pysäyttävät heti. Niitä ei hoideta kirjautumis-
tai uudelleenyrityssilmukalla. Paikallisen tallennuksen kadonnut
kuittaus käsitellään erikseen tilan selvityksenä, ei sokkona tehtävänä
uutena pilvihaku- tai kirjoitusyrityksenä.

### Haun aikana näkyvä raporttimäärä

**Hyväksytty 16.11.2026:** uusien raporttien määrä näkyy ja päivittyy
haun aikana. Omistaja valitsi tämän ensiversioon; koko odottavan jonon
määrää ei tarvitse selvittää ennen tallentamisen aloittamista.

Uusi tarkoittaa tähän aktiiviseen yritystyötilaan tällä hakukierroksella
ensimmäistä kertaa tallennettua alkuperäistä raporttia. Tunnistus käyttää
[vastaanoton lähde-, yritys- ja raporttitunnistetta](reception.md#saman-raportin-uudelleenhaku).
Paikallinen Käsittelemätön / Käsitelty -merkintä ei vaikuta laskuriin.
Pilven kaikkien raporttien määrä tai pilven ja paikallisen kannan
raporttimäärien erotus ei kerro uusien raporttien määrää.

Laskuri perustuu paikallisen vastaanotto-operaation varmistettuihin
tuloksiin. Se kasvaa vasta onnistuneen, pysyvän tuonnin jälkeen.
Jo vastaanotetun alkuperäisen uusintahaku ei kasvata sitä; virheellistä
tai ristiriitaista raporttia ei lasketa uudeksi onnistumiseksi.
Pelkkä sivun lataaminen tai tallennuspyynnön lähettäminen ei riitä.
Epäselvä tallennustulos selvitetään ennen määrän kasvattamista
[vastaanoton keskeytyssäännöillä](reception.md).
Käyttöliittymä saa laskurin saman aktiivisen hakuoperaation tilasta
paikallisen API-clientin kautta. [Tilavastaus](local-fetch-contract.md) sisältää saman operaation vahvistetun määrän listan sivukoosta riippumatta.

Ehdotetut käyttöliittymätekstit:

| Vaihe | Palaute |
| --- | --- |
| Haku alkaa | ”Haetaan raportteja…” |
| Kolme uutta tallennettu, haku jatkuu | ”Haetaan raportteja… 3 uutta raporttia tallennettu.” |
| Kierros valmis | ”Haku valmis. 3 uutta raporttia tallennettu, 17 oli jo vastaanotettu.” |
| Kierros valmis ilman uusia | ”Haku valmis. Ei uusia raportteja.” |
| Haku keskeytyy kolmen uuden jälkeen | ”3 uutta raporttia tallennettu. Haku keskeytyi; muita raportteja voi olla vielä hakematta.” |

Kesken haun nolla ei tarkoita, ettei uusia raportteja ole.
Tallennettu määrä ei ole jäljellä olevan pilvijonon koko.
Haun valmistuttua määrä kuvaa päättyneen kierroksen tuonteja, ei
reaaliaikaista pilvitilannetta. Haun aikana saapunut raportti voi löytyä
vasta seuraavalla kierroksella.

Uusi manuaalinen kierros aloittaa oman laskurinsa nollasta.
Keskeytyneen kierroksen jo tallennetut raportit ovat seuraavassa haussa
toistoja. Kadonneen vastauksen selvitys jatkaa saman operaation tilasta;
vanhaa laskuria ei päätellä uudelleen pelkästä raportin löytymisestä.
Työtilan vaihto mitätöi vanhan kierroksen palautteen myös määrän osalta.

Tämä näyttö käyttää nykyistä sivutettua lukuhakua. Se ei vaadi pilveen
vastaanottokuittausta, erillistä raporttitunnisteiden ennakkohakua tai
kokonaismääräkyselyä. Määrä ja loppupalaute pysyvät erillään paikallisen
listan sivukoosta, suodattimista ja lajittelusta.

### Palaute desktopin näkymässä

Haun tulos jää Työraportit-näkymään luettavaksi. Pysäyttävää virhettä
ei näytetä vain nopeasti katoavana ilmoituksena.
Lista ja aiemmat raportit säilyvät käytettävinä.
Palaute ei sisällä raportin raakasisältöä, pilvipolkuja tai tokeneita.

- Onnistunut kierros: ”Haku valmis. 3 uutta raporttia tallennettu, 17 oli jo vastaanotettu.”
- Onnistunut kierros ilman uusia: ”Haku valmis. Ei uusia raportteja.”
- Keskeytys: ”3 uutta raporttia tallennettu. Haku keskeytyi; muita raportteja voi olla vielä hakematta.” Lisäksi syy ja siihen sopiva toiminto.
- Epäselvä paikallinen tallennus: ”Haun tallennustulosta selvitetään.” Vahvistamatonta raporttia ei vielä lasketa onnistuneeksi.

Virheen saa kuitata käyttöliittymässä, mutta kuittaus ei ohita estävää
raporttia seuraavassa haussa. Myöskään pilvihaun valmistuminen ei muuta
raporttien Käsittelemätön / Käsitelty -merkintää.
Tarkat painiketekstit ja fokus-/ruudunlukijakäytös suunnitellaan UI-palassa.

## Rajaus nykyiseen EKYyn ja jatkotyö

Pilven uusi sopimus ei muuta nykyisten paikallisten moduulien
`{ error: string }` -vastauksia. Pilviadapteri muuntaa oman virheensä
Work Reportsin rajatuksi tulokseksi. [Paikallisen haun sopimus](local-fetch-contract.md)
tarkentaa tuontioperaation käynnistystä, tilan kyselyä ja tuloksen kuljetusta webiin.
Ei koko EKYn yhteistä uutta virhepakettia tai nykyisten reittien uudistusta.
[Yhteinen virhesopimus](../error-handling-principles.md#http-virhesopimus)

Hakuvastauksen v1-kuori, aikaleima, kursorin suojaus ja virheluokat on hyväksytty. Toteutuksen ja pilotin yhteydessä todennetaan

- [V1-kuoren validointi, kursorin avainkierto ja turvallinen lokitus](cloud-read-integrity.md) sekä sovittimen virhekoodien kytkentä suomenkielisiin käyttäjätoimiin.
- [Raportti- ja sivurajat](validation-and-limits.md) ja [koko kierroksen mitoitus](#hyväksytyt-haun-aika--ja-määrärajat).
- [Toimiston istunto ja yrityskohtainen lukuoikeus](cloud-access-and-limits.md) oikeassa ympäristössä.
- Tarvittavat Firestore-indeksit, puuttuvien järjestyskenttien eheystarkistus ja ylläpidon menettely pysäyttävälle aineistovirheelle.

Myöhemmässä toteutuksessa todennetaan normaali monisivuinen haku,
tyhjä loppusivu, tavurajaan päättyvä lyhyt sivu, yksinkin ylisuuri raportti,
sama vastaanottoaika usealla raportilla, millisekuntia tarkemmat ajat,
poistunut cursorin lähdedokumentti, muuttunut yritys/tili,
väärä tai toistuva cursor, tuntemattomat versiot, ei-JSON-virheet,
koko sivun palvelinvirhe ja raporttikohtainen paikallinen ristiriita.
Määränäytön testeissä varmistetaan, että 17 jo vastaanotettua ja kolme
uutta raporttia tuottavat uusien määräksi kolme listan sivukoosta ja
suodattimista riippumatta. Laskuri kasvaa vain vahvistetusta tuonnista;
katko, ristiriita, epäselvä tallennustulos tai saman operaation tilan
uudelleenlukeminen eivät kasvata määrää kahdesti. Alusta uusittu haku
tunnistaa aiemman kierroksen tuonnit toistoiksi. Keskeytyksen nollaa ei
esitetä onnistuneena ”ei uusia” -tuloksena, eikä vanhan työtilan laskuria
näytetä uudessa työtilassa. Nämä ovat tulevan toteutuksen testivaatimuksia.

Samalla varmistetaan, ettei haku, virhepalaute tai uusinta ylikirjoita
toimiston muokkauksia tai paljasta vieraan yrityksen tietoja.

Firebase-lähteet tarkistettu 16.11.2026. Tarkistus koskee dokumentoitua
palvelukäyttäytymistä; emulaattori-, laite-, pilvi- tai sovellustestejä ei
ole tehty tässä suunnittelupalassa.
