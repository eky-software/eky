# Raporttilistan ja raportin avaamisen paikalliset vastaukset

**Listan ja raportin avaamisen vastausrakenteet hyväksytty 16.11.2026. Ei toteutusta.**
Kolmen paikallisen tallennuksen [kuittaukset ja virhekoodit](local-response-contract.md)
on myös hyväksytty. Tämä dokumentti omistaa listan ja raportin
avaamisen vastaukset [paikallisen API:n](local-api.md) mukaan.
[Alkuperäisen erillinen katselu](#alkuperäisen-erillinen-katselu)
on myös hyväksytty. Myös [listan hakupyynnöt](local-list-query.md)
sekä [PDF:n käyttöpolku ja toteutuslinja](pdf-and-print.md) on hyväksytty.
[Hyväksytyt vastausrajat](local-responses-and-save-errors.md) säilyvät:
listasivu 1 MiB, raportin avaus 768 KiB ja alkuperäinen 384 KiB.

## Yhteiset vastuut ja nykyinen vertailukohta

Listaus ja avaus lukevat aktiivisen yritystyötilan paikallista tietoa.
Ne eivät hae pilvestä, kirjoita työversiota tai muuta käsittelytilaa.
Backend vahvistaa yrityksen ja lukuoikeuden. JSON ei valitse työtilaa.

EKYn [virheenkäsittelyn periaatteet](../error-handling-principles.md),
[UI-periaatteet](../../design/ui-principles.md) ja
[yhteinen viestien esitysrakenne](../ui-design-system-roadmap.md) omistavat
virheketjun ja käyttäjäpalautteen. Niitä ei määritellä uudelleen tässä.
Work Reports tarkentaa vain omat vastauskenttänsä, niiden validaation ja
virheen kohdistuksen kyseiseen lukuun. Uutta yleistä virhehallintaa,
loggeria, i18n-järjestelmää tai rinnakkaista ilmoituskomponenttia ei rakenneta.

Lähdekoodista tarkistettu 16.11.2026:
[laskulistan HTTP-vastaus](../../../apps/backend/src/modules/invoicing/http/approvedInvoiceQueryRoutes.ts)
käyttää nimettyä listakuorta sekä kenttiä `page`, `pageSize`,
`totalCount` ja `totalPages`.
[API-clientin lukija](../../../packages/api-client/src/invoicing/approvedInvoices/approvedInvoiceViewResponse.ts)
tarkistaa vastausrakenteen.
[Nykyinen sivunvaihdon hook](../../../apps/web/src/features/invoicing/hooks/useApprovedInvoicePage.ts)
hakee tarvittaessa viimeisen olemassa olevan sivun uudelleen.
Nämä ovat lähdehavaintoja, eivät tämän suunnitteluvuoron testiajoa.

Work Reports käyttää samoja sivutuksen käsitteitä omassa sopimuksessaan.
Laskutuksen sisäistä readeria, hookia tai laskulle pakollisia
päiväys-/summakenttiä ei tuoda työraportin DTO:hon.
Yhteisen geneerisen vastauspaketin luomista ei tarvita.

## Paikallisen listan vastaus

Ehdotettu `GET /work-reports` palauttaa HTTP 200 ja
`{ workReportPage: { ... } }` -kuoren.
Yksi vastaus koskee yhtä käsittelyryhmää ja yhtä sivua.

| Kenttä kuoren sisällä | Hyväksytty tyyppi ja merkitys |
| --- | --- |
| `reports` | Sivun raporttien yhteenvetorivit. Ei kirjauksia, tarvikkeita tai viestitekstejä. |
| `handlingState` | `unhandled` tai `handled`; vastaa pyydettyä ryhmää ja jokaista palautettua riviä. |
| `page` | Pyydetty sivunumero, turvallinen kokonaisluku vähintään 1. |
| `pageSize` | Pyydetty 5, 20, 50 tai 100; oletus 20. |
| `totalCount` | Tämän ryhmän ja nykyisen hakuehdon kaikki paikalliset osumat ennen sivutusta. Ei pilvijonon määrä. |
| `totalPages` | `ceil(totalCount / pageSize)`; tyhjässä tuloksessa 0. |

Yhden `reports[]`-rivin kentät ovat `reportId`, `title`,
`site`, `contentSource`, `handlingState` ja `cloudReceivedAt`.
`site` sisältää aina `name`- ja `address`-avaimet:
merkkijonon tai `null`, jos kyseinen tieto puuttuu tallennetusta
sisällöstä. Annettu tyhjä merkkijono säilyy tyhjänä.
Vähintään toinen kohdetieto on hyväksyttyjen sääntöjen mukaan ei-tyhjä.
Tämä on listan lukuprojektio, ei kirjoituspyynnön sisältö.

`contentSource` on `original` tai `workingCopy`.
Nimi ja kohde tulevat kokonaan kyseisestä sisältöversiosta.
Työversion tyhjää kenttää ei täydennetä alkuperäisestä.
Työntekijän viestiä, Toimiston lisätietoja, taloyhtiötekstiä,
raportin rivejä tai muutosrevisioita ei tarvita listakuoreen.
Pelkkä listavastaus ei riitä muokkauksen lähtötiedoksi.

```json
{
  "workReportPage": {
    "reports": [
      {
        "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
        "title": "Kylppärityö Esimerkkikuja 12 A 1",
        "site": {
          "name": "Asunto A 1, kylpyhuone",
          "address": "Esimerkkikuja 12 A 1"
        },
        "contentSource": "original",
        "handlingState": "unhandled",
        "cloudReceivedAt": "2026-11-16T08:30:00.123456Z"
      }
    ],
    "handlingState": "unhandled",
    "page": 1,
    "pageSize": 20,
    "totalCount": 1,
    "totalPages": 1
  }
}
```

Sivun rivit ja osumamäärä luetaan samasta johdonmukaisesta paikallisesta
tilasta. Client tarkistaa koko kuoren, yksilölliset raporttitunnisteet,
ryhmän, sivutuksen ja metatietojen keskinäisen vastaavuuden.
Odotettu rivimäärä on `min(pageSize, max(0, totalCount - (page - 1) * pageSize))`;
numeroiden laskenta ei saa ylittää turvallista kokonaislukualuetta.
Myös pyynnön sivutusoffset tarkistetaan ennen tietokantakyselyä.
Virheellistä sivua ei hyväksytä osittain.

Laskutuksen nykyisen mallin mukaan backend ei vaihda pyydettyä sivua
huomaamatta. Jos pyydetään sivua 3 mutta sivuja on enää 2,
vastaus sisältää `page: 3`, `totalPages: 2` ja `reports: []`.
UI hakee tällöin sivun `max(1, totalPages)` uudelleen.
Tyhjässä ryhmässä `totalCount: 0` ja `totalPages: 0`;
oletuspyynnön sivu on silti 1. Sivutus piilotetaan tyhjältä ryhmältä.
Sivun korjaus on rajattu luku, ei hallitsematon hakusilmukka.

Käsittelemättömät ja käsitellyt käyttävät omia pyyntöjään, sivujaan ja
sivukokojaan. Kahden ryhmän vastaukset eivät muodosta yhteistä
tietokantasnapshotia. Käsittelymerkinnän muutoksen jälkeen molempien
ryhmien vanhat tulokset mitätöidään ja luetaan uudelleen.
Vanha vastaus ei saa tuoda siirrettyä raporttia takaisin vanhaan ryhmään.
Jos eri lukuhetkistä syntyy sama tunniste kahteen ryhmään,
näkymä merkitään päivitettäväksi ja ryhmät luetaan rajatusti uudelleen;
ristiriitaa ei kuitata kahdeksi eri raportiksi.

Sallitut lajittelut ja oletukset säilyvät
[listan käyttömallin](module-and-desktop.md#listan-suodatus-ja-version-näyttäminen)
mukaisina. Hakutekstiä ja lajittelua ei kaiuteta vastaukseen;
client sitoo vastauksen lähetyshetken ryhmään, hakuehtoihin ja
pyyntöjärjestykseen. Muuttuneen haun vanha vastaus hylätään.
Tarkkoja query-avaimia, hakutekstin rajaa, suomalaista tekstilajittelua
ja tasatilanteiden järjestystä tarkentaa [hyväksytty hakusopimus](local-list-query.md).
Kaikki-suotimen UI tekee kaksi ryhmäkohtaista lukua; API:in ei lisätä
kolmatta yhdistettyä, kahden täyden sivun vastausta.

## Raportin avaamisen vastaus

Ehdotettu `GET /work-reports/:reportId` palauttaa HTTP 200 ja
`{ workReport: { ... } }` -kuoren.
Tämä on katselun ja muokkauksen lähtötieto, ei tallennuskuittaus.

| Kenttä kuoren sisällä | Hyväksytty merkitys |
| --- | --- |
| `reportId` | Pyydetyn raportin pysyvä UUID. |
| `canManageWorkReports` | Valinnainen boolean. Vain `true` näyttää toimiston muokkaustoiminnot. Arvolla `false` tai kentän puuttuessa raportti avautuu lukutilaan. |
| `content` | Täsmälleen yksi sisältöversio: `source`, `revision` ja `value`. |
| `authorName` | Alkuperäisen vapaaehtoinen tekijänimi merkkijonona tai null, jos kenttä puuttuu. Readonly, ei työversion kenttä. |
| `officeMessage` | Alkuperäinen työntekijän viesti: merkkijono tai `null`, jos alkuperäisessä ei ollut tätä kenttää. Tyhjä merkkijono säilyy tyhjänä. |
| `officeNotes` | `text`-merkkijono ja oma `revision` (UUID tai `null`). |
| `handlingState` | `value` (`unhandled` tai `handled`) ja oma `revision` (aina UUID). |
| `received` | Varmennetut `cloudReceivedAt` ja `localImportedAt`. |

Backend muodostaa `canManageWorkReports`-arvon onnistuneessa avauksessa saman
muokkausoikeustarkistuksen perusteella kuin tallennuksessa. Se käyttää
avauspyynnön varmennettua `localSession`-istuntoa, toimijaa ja vahvistettua
vastaanottajatyötilaa. Jokainen PUT tarkistaa oikeuden uudelleen myös silloin,
kun käyttäjälle on jo näytetty muokkauspainike. Lukuoikeuden puuttuessa
palvelin palauttaa sovitun virhevastauksen ilman raporttia.

Kenttä kuuluu vain avausvastauksen `workReport`-kuoreen. Asiakas hylkää
vastauksen, jos annettu arvo on esimerkiksi `null`, `1` tai `"true"`.
Uusi asiakas avaa WR-01:n vastauksen lukutilassa. WR-01:n asiakas hylkää
uuden kentän tuntemattomana, joten päivitetty backend ja lukija toimitetaan
samassa desktop-paketissa.

`content.source: "original"` edellyttää `content.revision: null`.
`value` sisältää alkuperäisestä johdetun muokattavan sisältöosan.
`content.source: "workingCopy"` edellyttää UUID-revisiota, ja
`value` sisältää kokonaan nykyisen toimiston työversion.
Näiden osien yhdistelmää ei sallita.
Alkuperäisen kokonaista JSON-raporttia ei tuoda työversion rinnalle;
sitä varten on oma hyväksytty lukukäyttötapaus.

`content.value` sisältää vain `title`, `site` ja `entries`
sekä niiden nykyisen sisältösopimuksen kentät.
Valinnaisen tiedon puuttuminen ja annettu tyhjä teksti säilyvät
eroteltuina; tässä sisältöosassa puuttuvaa kenttää ei korvata
`null`-arvolla tai lisätyllä oletustekstillä.
Lukuprojektion `null`-esitykset koskevat vain yllä erikseen nimettyjä
kuoren ja listan kenttiä. Koko avausvastausta ei voi lähettää
sellaisenaan tallennuspyyntönä.

Alkuperäisessä haarassa riveille ei keksitä pysyviä paikallisia
`entryId`-/`materialId`-tunnisteita.
Muokkaa luo ne vasta muokkaustilaan
[hyväksytyllä tavalla](content-save.md#rivien-tunnisteet).
Työversiohaarassa jokaisella kirjauksella ja tarvikkeella on jo
tallennettu tunniste; client tarkistaa niiden muodon, yksilöllisyyden
ja tarvikerivien kuulumisen oikeaan kirjaukseen.
Alkuperäisen haaran sisältö validoidaan alkuperäisen ehdoilla,
työversiohaara hyväksytyillä keskeneräisen paikallisen version ehdoilla.
Tarkka valinnaisten sisältökenttien kirjoitusmuoto viimeistellään
sisältösopimuksessa; tämä kuori ei muuta sitä.

Esimerkki raportista ennen ensimmäistä sisältökorjausta, mutta
toimiston lisätiedon tallennuksen jälkeen:

```json
{
  "workReport": {
    "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
    "canManageWorkReports": true,
    "authorName": "Esimerkkitekijä",
    "content": {
      "source": "original",
      "revision": null,
      "value": {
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
        ]
      }
    },
    "officeMessage": "Asiakas toimitti laatat itse.\nSovittiin, että ylimääräiset laatat jätetään asiakkaalle.",
    "officeNotes": {
      "text": "Tarkistetaan tarvikkeet ennen laskun tekemistä.",
      "revision": "87418305-04b8-4139-a71c-06f747a661dd"
    },
    "handlingState": {
      "value": "unhandled",
      "revision": "48f552e2-264e-4a1d-8db1-126bd7e6a733"
    },
    "received": {
      "cloudReceivedAt": "2026-11-16T08:30:00.123456Z",
      "localImportedAt": "2026-11-16T09:00:00.000Z"
    }
  }
}
```

Koskaan kirjoittamattomat lisätiedot esitetään muodossa
`{ text: "", revision: null }`. Tällaisen objektin palauttaminen
ei luo lisätietotietuetta. Tyhjennetty aiemmin tallennettu lisätieto
on `{ text: "", revision: UUID }`.
Puuttuva käsittelytietue tai vioittunut työversio on lukuvirhe,
ei lupa palauttaa oletustilaa tai alkuperäistä sen tilalle.

Avauksen sisältö, viesti, lisätiedot, käsittelytila ja metatiedot
luetaan yhdestä johdonmukaisesta paikallisesta tilasta.
Osien revisiot pysyvät erillisinä: toisen osan muutos ei tee
lisätietojen kuittauksesta ristiriitaista.
Tunnisteita ei järjestetä aikajärjestykseen eikä niitä päätellä päivämääristä.

`cloudReceivedAt` säilyttää
[pilvihaun suunnitellun UTC-mikrosekuntitarkkuuden](read-api.md#aikaleima-ja-alkuperäisen-vertailu).
Sitä ei katkaista JavaScriptin millisekuntitarkkuuteen API:ssa tai lajittelussa.
`localImportedAt` on ensimmäisen paikallisen commitin
UTC-ISO-aikaleimaksi millisekuntitarkkuudella; tuonnin toisto ei muuta sitä.
Kellonaikoja näytetään käyttöliittymässä paikallisessa muodossa.
Nämä ajat eivät korvaa kirjauksen kalenteripäivää.

Kuori palauttaa vain käyttöön tarvittavat lähdetiedot.
Pilven UID, ympäristö- ja yrityssidonta säilyvät varmennetuissa
taustatiedoissa; niiden lähettämistä rendererille ei tarvita tähän näkymään.
Tunnistetta ei korvata keksityllä työntekijän nimellä.
Myöhempi tekijän näyttönimi tarvitsee oman lähde- ja käyttösopimuksen.

## Yhteenveto, lukurajat ja näkymän päivitys

Sovittu tunti- ja tarvike-yhteenveto johdetaan näkyvistä
`content.value.entries`-riveistä; tämän vastauksen mukana ei kulje
toista täydellistä rivi- tai tarvike-erittelyä.
Puuttuvia tunteja ei esitetä kirjattuna nollana.
Yhteenvedon laskennan omistaa Work Reportsin sovittu laskentasääntö;
tarkka domain/application- ja esityskytkentä rajataan toteutuksessa.
Laskutuksen hinnoittelu- tai verosääntöjä ei lisätä raporttinäkymään.

Vastausten kokonaisbudjetit ja rajattu lukeminen säilyvät.
Listan nimelle ja kahdelle kohdetekstille varattu mitoitus ei kasva;
lisäkentät ovat rajattuja tunnisteita, enum-arvoja ja aikaleimoja.
Avauksessa sisältö, työntekijän viesti ja lisätiedot esiintyvät kerran.
Hyväksytyn enimmäisraportin on mahduttava avaukseen myös työversion
rivitunnisteiden ja metatietojen kanssa. Sarjallistetut ääritapaukset
todennetaan ennen toteutuksen hyväksyntää.

Uusi avaus tai uudelleenluku ei saa korvata tallentamatonta muokkaustilaa.
Tuloksen tarkistus lukee vertailutilan erikseen ja käyttää kyseisen
tallennusosan revisiota. Vanhan työtilan, aiemman raportin tai aiemman
hakukerran vastaus ei päivity nykyiseen näkymään.
Raportin avaaminen listalta lukee raportin tuoreena; listan versiomerkintä
ei lukitse muokkauksen versiota.

GET-virhe käyttää EKYn yhteistä virhepolkua ja
[hyväksyttyä lukuhäiriön käsittelyä](local-responses-and-save-errors.md#missä-vastaus-rajataan).
Se ei käynnistä kirjoitusta tai tallennuksen tuloskyselyä.
Virhe ei muutu tyhjäksi listaksi, puuttuvaksi lisätiedoksi tai nollasummaksi.
Tavallisen lukupyynnön uusi yritys on luku.
Jos GET on osa jo epäselvän kirjoituksen selvitystä, sen virhe jättää
aiemman tallennuksen epäselväksi hyväksytyn selvityssopimuksen mukaisesti.
Raporttia ei löydy ja vieraan yrityksen raportti käyttävät samaa turvallista
404-vastausta. Tähän palaan ei lisätä uusia yleisiä virhekoodeja.

## Toteutuksen näyttö ja seuraava tarkennus

Tulevat testit kattavat sivukoot ja tyhjän ryhmän, sivurajan ylityksen,
ryhmänvaihdon, myöhäiset vastaukset sekä rivien ja lukumäärän johdonmukaisuuden.
Avauksesta testataan alkuperäinen ja työversio, viestiraportti ilman rivejä,
puuttuva/tyhjennetty lisätieto, rivitunnisteiden elinkaari,
erillisten revisioiden säilyminen ja molempien aikaleimojen tarkkuus.
Yritysraja, puuttuva raportti, vioittunut tallenne, ylisuurten vastausten
torjunta ja tallentamattoman syötteen säilyminen todistetaan oikealla tasolla.
Diagnostiikka, turvalliset koodit ja suomenkielinen käyttäjäpalaute käyttävät
[nykyistä testaussuunnitelmaa](quality-and-testing.md), eivät omaa rinnakkaista ketjua.

Alkuperäisen erillisavauksen alla oleva sopimus on hyväksytty.
[Listan query- ja tekstilajittelusopimus](local-list-query.md) sekä
[PDF:n käyttöpolku ja toteutuslinja](pdf-and-print.md) on hyväksytty.
Myös [PDF:n tarkat HTTP-/IPC-sopimukset ja resurssirajat](pdf-preview-contract.md)
on hyväksytty kohdassa 6; toteutusnäyttö on vielä tekemättä.
Sisällön valinnaisten kenttien täsmällinen muoto tarkennetaan erikseen.
Pysyvä skeema, elinkaari- ja palautuskytkentä sekä ohjelmistotestit
ovat edelleen toteuttamatta.

## Alkuperäisen erillinen katselu

**Hyväksytty 16.11.2026.** Muuttumaton alkuperäinen ja sen oma
lukukäyttötapaus säilyvät. Tämä sopimus määrittää vastauksen kuoren
ja katselun toiminnan kesken muokkauksen.

### Alkuperäisen lukuvastaus

Ehdotettu `GET /work-reports/:reportId/original` palauttaa HTTP 200 ja
`{ originalWorkReport: { report, received } }`.
Luku käyttää aktiivisen yrityksen paikallista alkuperäissnapshotia
ja sen vastaanottotietoja. Pilviyhteyttä tai pilvi-istuntoa ei tarvita.
Backend tarkistaa paikallisen toimijan, yritysrajan ja raportin lukuoikeuden.

| Kenttä | Hyväksytty sisältö |
| --- | --- |
| `report` | Koko tallennettu alkuperäinen versionoitu raportti JSON-objektina: `schemaVersion`, `reportId` ja kyseisen siirtoversion raporttisisältö, myös työntekijän viesti. |
| `received` | Samat `cloudReceivedAt`- ja `localImportedAt`-kentät sekä aikaleimamuodot kuin tavallisessa raportin avauksessa. |

Raporttitunniste tarkistetaan pyydettyä tunnistetta vasten.
`schemaVersion` kuuluu alkuperäiseen siirtomuotoon; paikalliselle kuorelle
ei lisätä erillistä versiota. Vapaaehtoinen authorName pysyy report-sisällössä. Varmennettu pilven
tekijätunnus, yrityssidonta ja ympäristö pysyvät backendin lähdetiedoissa. Niitä ei tarvita tämän
katselun vastauksessa eikä niistä päätellä työntekijän näyttönimeä.

`report` säilyttää alkuperäisen tietosisällön: kirjauksien ja tarvikkeiden
järjestyksen, sadasosat sekä puuttuvan ja tyhjän kentän eron.
Työversion rivitunnisteita, revisioita, Toimiston lisätietoja tai
käsittelymerkintää ei lisätä alkuperäiseen tai tähän vastaukseen.
Tietokannan JSON-teksti jäsennetään ja validoidaan ennen palautusta.
Se ei kulje uudelleen escapoituna JSON-merkkijonona. Kyse on
[hyväksytystä sisältösnapshotista](local-data-and-module.md#hyväksytty-tallennusmuoto),
ei alkuperäisten verkkotavujen tai allekirjoitetun asiakirjan esityksestä.

Saman esimerkkiraportin alkuperäinen, vaikka toimisto olisi jo muuttanut
omaa työversiotaan tai lisätietojaan:

```json
{
  "originalWorkReport": {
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
    "received": {
      "cloudReceivedAt": "2026-11-16T08:30:00.123456Z",
      "localImportedAt": "2026-11-16T09:00:00.000Z"
    }
  }
}
```

Backend ja client validoivat koko kuoren, rajat ja alkuperäisen
tuetun siirtoversion ennen näyttämistä. Tuntematon siirtoversio,
vioittunut snapshot tai puuttuva vastaanottotieto tuottaa lukuvirheen.
Sisältöä ei täydennetä työversiosta eikä korjata pilvihaulla.
Tämä käyttötapaus lukee vain alkuperäisen ja sen metatiedot;
se ei tarvitse työversion tai lisätietojen onnistunutta lukua.

Alkuperäisen oma hyväksytty kokonaisraja on 384 KiB.
256 KiB:n sisältöobjektin ja 8 KiB:n metatietovaran mitoitus sekä
rajattu vastausluku noudattavat [yhteistä vastauskokosopimusta](local-responses-and-save-errors.md#avauksen-ja-alkuperäisen-mitoitus).
Siirtoversioiden lukutuki säilytetään vanhoille hyväksytyille raporteille.
Uuden version lisääminen edellyttää sen omaa validaatiota ja
katselusovitusta; se ei kirjoita vanhaa alkuperäistä uudelleen.

### Katselun käyttö ja keskeneräiset muutokset

**Näytä alkuperäinen** avaa saman Työraportit-työalueen erillisen
lukutilan otsikolla **Työntekijän alkuperäinen raportti — vain luku**.
Näkymä näyttää alkuperäisen nimen, kohdetiedot, annetun taloyhtiötekstin,
päiväkirjaukset, tarvikkeet ja työntekijän viestin. Yhteenveto lasketaan
vain alkuperäisen riveistä samoilla sovituilla säännöillä.
Viestiraportissa ei näytetä tyhjiä työ- tai tarviketaulukoita.
Vastaanottoajat nimetään **Vastaanotettu pilveen** ja **Tuotu desktopiin**;
niitä ei esitetä työntekijän ilmoittamina työ- tai lähetysaikoina.

Lukutilassa ei ole raporttikenttien muokkausta, käsittelymerkinnän
vaihtoa tai työversion palautusta alkuperäiseksi. Tekstit näytetään
tekstinä rivinvaihdot säilyttäen, ilman HTML:n suorittamista.
Uutta selainikkunaa, reitityskirjastoa tai muuta riippuvuutta ei tarvita.

- Katselun voi avata raportin katselusta tai muokkauksesta, myös silloin
  kun muokkauksessa on keskeneräinen kelvoton syöte.
- Raportin omistava UI-tila säilyttää muokkauskentät, niiden
  tallennusjonot ja viimeksi vahvistetut revisiot. Alkuperäisen luku
  ei korvaa muokkauslomaketta eikä käynnistä uutta tallennusta,
  hylkäystä tai pysyvien rivitunnisteiden luontia.
- Ennen avausta tehdyn muutoksen automaattitallennus ja mahdollinen
  tuloksen selvitys jatkavat sovittua elinkaartaan. Lukutilan avaaminen
  tai sulkeminen ei kiirehdi, nollaa tai peru niitä. Alkuperäisen
  GET-vastaus ei kuittaa mitään paikallista muutosta tallennetuksi.
- Tallennuksen odotus, virhe tai epäselvä tulos näkyy edelleen
  raporttitason palautteessa, selvästi **Toimiston muutoksia** koskevana.
  Kentän korjaaminen tehdään palaamalla omaan muokkaukseen;
  alkuperäisen kenttiä ei merkitä toimiston syötevirheellisiksi.
- **Takaisin raporttiin** palaa samaan edeltävään katselu- tai
  muokkaustilaan syötteet ja vieritys säilyttäen. Se sulkee vain
  alkuperäisen lukutilan; se ei jätä omistavaa raporttia eikä käynnistä
  poistumistallennusta. Fokus palautuu avaavaan toimintoon.
- Raportista listaan, toiseen moduuliin tai työtilaan poistuminen
  noudattaa edelleen [hyväksyttyä poistumissuojaa](module-and-desktop.md#automaattitallennus-ja-poistuminen).
  Alkuperäisen katselu ei tarjoa kiertotietä epäselvän tallennuksen
  selvityksen tai tallentamattomien muutosten käsittelyn ohi.
- Työtilan, raportin tai runtimen vaihdon vanha vastaus ei päivity
  uuteen näkymään. Työtilan vaihto mitätöi myös alkuperäisen katselutiedon.
  Näytön ja mahdollisen muistivälimuistin rajaus kuuluu saman featuren
  elinkaareen; erillistä pysyvää katselukopiota ei luoda.

Jos alkuperäisen luku epäonnistuu, muokkaustila säilyy.
Katselussa näytetään EKYn yhteisellä virherakenteella esimerkiksi
**Alkuperäistä raporttia ei voitu avata. Voit yrittää avaamista uudelleen
tai palata raporttiin.** Toiminnot ovat **Yritä uudelleen** (vain luku)
ja **Takaisin raporttiin**. Puuttuvalle raportille ja käyttöoikeusvirheelle
käytetään yhteisen sopimuksen omaa turvallista palautetta.
Lukuvirhe ei peitä erillistä tallennuksen epäselvyyttä eikä muuta sitä
onnistumiseksi tai varmistetuksi epäonnistumiseksi.
Tähän katseluun ei lisätä uutta virhehallintaa tai syykoodiperhettä.

### Katselun tuleva hyväksyntänäyttö

Tulevat testit osoittavat, että alkuperäinen pysyy samana työversion,
lisätiedon ja käsittelymerkinnän muutosten jälkeen. Avaus ja paluu eivät
kirjoita raporttitietoja tai luo työversiota; ennestään käynnissä olevan
automaattitallennuksen sivuvaikutukset erotetaan katselun omista toimista.
Keskeneräinen tuntisyöte, tallennusjono, kadonnut kuittaus ja viestiraportti
testataan katselun avaamisen ja paluun läpi.

Lukuvirhe, tuntematon siirtoversio, väärä raporttitunniste, vanha vastaus,
yritysrajan ylitys ja kokorajan ylitys eivät näytä osittaista tai toisen
version sisältöä. Näppäimistö, fokus, turvallinen tekstiesitys ja
raporttitason tallennuspalautteen näkyvyys testataan käyttöpolussa.
Kokorajojen ääritapaukset tarkistetaan sarjallistettuina.
[EKYn yhteiset testaus- ja diagnostiikkakytkennät](quality-and-testing.md)
säilyvät; hyväksytty suunnitelma ei väitä ohjelmistotestejä tehdyiksi.
