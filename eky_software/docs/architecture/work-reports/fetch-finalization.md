# Hakuoperaation päättäminen, lisävirhe ja käyttäjäpalaute

**Kokonaisuus hyväksytty 17.11.2026. Ei toteutusta.**
Omistaja pyysi käsittelemään seuraavan suunnitteluvaiheen laajempana
kokonaisuutena. Tämä paketti yhdistää keskeytyksen ja tallennusvirheen
kilpailutilanteet, toimistolle näytettävän palautteen, paikallisten POSTien odotusrajat ja
[hyväksytyn diagnostiikkatapahtumien sopimuksen](quality-and-testing.md#haun-hyväksytty-tapahtumasopimus).

[Kahdeksan kentän tilavastaus ja virhekoodit](local-fetch-contract.md),
[tilakysely ja tulossäilytys](local-api.md#hyväksytty-tilakysely-ja-näkymän-elinkaari)
sekä [pysäytysraja](reception.md#perumisen-ja-aikarajan-tarkennus) on hyväksytty.
Omistajan tämän kokonaisuuden hyväksyntä kattaa lisävirhekentän,
laajennetun tila–syy-säännön, palautematriisin, POSTien odotusrajat ja
linkitetyn tapahtuma-/projektiosopimuksen. [Käynnistysluvan mekanismi](fetch-start-admission.md)
on myös hyväksytty 17.11.2026.

## Ensisyy, lisävirhe ja varmistettu kirjoitustulos

Omistava käyttötapaus sarjoittaa pysäytyspäätöksen samassa rajassa, jossa
se estää seuraavan pilvipyynnön ja raporttitransaktion aloittamisen.
Ensisyyn ratkaisee tässä rajassa ensimmäisenä voimaan tullut tapahtuma,
ei käyttöliittymän napinpainalluksen tai eri prosessien seinäkellon aika.

Erota kolme tietoa:

1. `reasonCode` kertoo ensimmäisen voimaan tulleen pysäytyksen tai virheen.
   Sitä ei vaihdeta jälkikäteen perumiseksi, tunnetummaksi virheeksi tai
   onnistumiseksi.
2. `completionErrorCode` kertoo ensimmäisen aidon erillisen
   myöhemmän paikallisen tallennus- tai selvityshäiriön. Uudempi lisävirhe
   ei korvaa sitä. Turvalliset tekniset ensisyyt ja lisähavainnot säilyvät
   omistavassa diagnostiikkaketjussa.
3. `writeOutcomePending` kertoo, onko aloitetun kirjoituksen tulos vielä
   selvittämättä. Virheen syyn tietäminen ei todista rollbackia.
   HTTP-katkos tai lokikirjoituksen virhe ei todista business-epäselvyyttä.

Hallittu, perumisen vuoksi tehty onnistunut rollback ei ole uusi
tallennusvirhe. Myöskään perumisen aiheuttamaa odotettua verkko-odotuksen
katkaisua ei luokitella uudeksi verkkoviaksi. Tavallisen keskeneräisen
transaktion odottaminen pysäytyksen jälkeen erotetaan tilanteesta,
jossa tallennusraja ei enää pysty vahvistamaan commitin tai rollbackin tulosta.

## Hyväksytty lisävirhekenttä

Aiempi seitsemän kentän vastaus laajennettiin kahdeksaan kenttään,
jotta alkuperäinen pysäytyssyy ja myöhempi virhe voidaan esittää erikseen.
Hyväksytty **aina mukana oleva** lisäkenttä:

| Kenttä | Hyväksytty sopimus |
| --- | --- |
| `completionErrorCode` | `null`, `WR_FETCH_STORAGE_FULL`, `WR_FETCH_LOCAL_SAVE_FAILED` tai `WR_FETCH_INTERNAL_ERROR`. Viimeinen on luokittelemattoman paikallisen päättämis-/selvityshäiriön turvallinen fallback. |

Ei uutta vapaata viestiä, virhelistaa, HTTP-kuorta tai riippuvuutta.
Koko tilakuvan ja `current`-kuoren 4 KiB:n raja säilyy.
Kentän muutos kasvattaa `statusVersion`:ia. Sama kenttä on mukana
käynnistys-, tila- ja keskeytysvastauksessa sekä säilytetyssä lopputuloksessa.

Lisävirhe saa olla ei-null vain `stopping`- ja `failed`-tilassa.
`running`, `completed` ja tavallinen `stopped` vaativat `null`:n.
Lisäkoodia ei aseteta pelkästä tilakyselyn katkoksesta, normaalista
perumisrollbackista tai best effort -lokituksen häiriöstä.
Ensisyyn virhettä ei kopioida lisävirheeksi. Kaksi eri todettua virhettä
voi kuitenkin saada saman julkisen yleiskoodin; tekninen vaihe ja syy
erottavat ne diagnostiikassa.

**Hyväksytty tila–syy-säännön laajennus:** kun omistetut työt ja
kirjoitustulos on selvitetty, lopputila on `failed`, jos ensisyy on
virhe tai `completionErrorCode` ei ole null. Näin
`failed + WR_FETCH_CANCELLED + ei-null lisävirhe` on sallittu
yhdistelmä. Se kuuluu nyt yhteiseen kahdeksan kentän vastaussopimukseen.
Vakavaa lisävirhettä ei jätetä pelkän normaalin keskeytysmerkinnän alle.

Esimerkki: peruminen tuli ensin, sitten todettiin levytilavirhe.
Kirjoituksen lopputulos on jo selvitetty; kaksi raporttia on varmasti tuotu:

```json
{
  "operationId": "d9a212ea-14e2-4a2f-8778-cd1c97f6e2db",
  "statusVersion": 7,
  "state": "failed",
  "newReportCount": 2,
  "duplicateReportCount": 12,
  "reasonCode": "WR_FETCH_CANCELLED",
  "writeOutcomePending": false,
  "completionErrorCode": "WR_FETCH_STORAGE_FULL"
}
```

Tämä esimerkki noudattaa hyväksyttyä kahdeksan kentän sopimusta.
Kaikki saman desktop-jakelun tuottajat, lukijat, esimerkit ja testit
käyttävät sitä toteutuksessa. Parseria ei löysennetä tuntemattomille
kentille, eikä seitsemän kentän vaihtoehtoa toteuteta rinnalle.

## Kilpailutilanteiden yhteinen käsittely

| Tilanne omistavan käyttötapauksen järjestyksessä | Tila ja laskurit | Toimistolle näytettävä palaute |
| --- | --- | --- |
| Peruminen ennen seuraavan transaktion alkua | Hallittu `stopped`, ei uutta transaktiota eikä lisävirhettä. | ”Haku keskeytettiin. 2 uutta raporttia tallennettu.” |
| Peruminen jo alkaneen kirjoituksen aikana; commit varmistuu myöhemmin | Ensin `stopping`, tarvittaessa pending; lopuksi `stopped`. Juuri tämän kierroksen varmistunut commit saa kasvattaa määrän 2 → 3. | ”Hakua keskeytetään…” → ”Haku keskeytettiin. 3 uutta raporttia tallennettu.” |
| Peruminen ja tarkoituksellinen onnistunut rollback | `stopped`, määrä ei kasva kyseisestä raportista, lisävirhe null. | Normaali keskeytyspalaute; ei tallennusvirhettä. |
| Peruminen ensin, sitten aito tallennusvirhe ja tulos varmistuu | `failed`, ensisyy säilyy, lisävirhekoodi mukana. Aiemmat commitit säilyvät. | ”Haun keskeyttämisen aikana ilmeni tallennushäiriö. 2 uutta raporttia tallennettu.” Lisäksi syyn mukainen seuraava toimi. |
| Tallennusvirhe ensin, peruminen myöhemmin | `reasonCode` säilyttää virheen; myöhempi cancel ei peitä sitä. `failed` vasta tuloksen varmistuttua. | Tallennusvirheen palaute ja varmistetut määrät; ei pelkkää ”Keskeytetty”-ilmoitusta. |
| Turvaraja ensin, tallennusvirhe myöhemmin | Sama lisävirhemalli kuin käyttäjän perumisessa; rajasyy säilyy. | ”Haku pysähtyi turvarajaan. Päättämisen aikana ilmeni tallennushäiriö.” |
| Kirjoitustulos jää epäselväksi | `stopping`, pending true; ei päätetilaa, poistamista tai uutta hakua. | ”Viimeisen raportin tallennustulosta selvitetään. Tähän asti on varmasti tallennettu 2 uutta raporttia.” |
| Valmis päätetila ennen perumisen voimaantuloa | Sama muuttumaton päätetila; ei uutta lopputapahtumaa. | Jo varmistunut lopputulos säilyy. |
| Vain tilakyselyn tai lokikirjoituksen häiriö | Hakuoperaation todellinen tila ei muutu niiden perusteella. | Tilakyselyllä oma epävarmuuspalaute; lokihäiriöllä nykyinen omistavan runtimen palaute. |

Esimerkkiluvut ovat synteettisiä. UI muodostaa määrät vahvistetusta
tilakuvasta ja näyttää ennestään vastaanotettujen määrän erikseen.
Se ei päättele viimeisen yksittäisen raportin puuttumista tai onnistumista
virhekoodista tai laskurin muutoksesta. Siksi yleinen häiriöteksti ei
lupaa, että ”viimeistä raporttia ei tallennettu”, jos DTO ei todista sitä.

Tarkka syy ja sivuvaikutus ovat eri asioita. Todettu levytilavirhe
ohjaa vapauttamaan levytilaa. Yleinen paikallinen häiriö ohjaa
diagnostiikan tai ylläpidon selvitykseen. Tuntematonta teknistä
virhettä ei nimetä levytilavirheeksi pelkän vaiheen perusteella.
Lisävirheen varoitus näkyy myös näkymään palattaessa säilytetystä tilakuvasta.

## Käyttäjän toiminnot ja odotusaika

Keskeneräinen tai epäselvä operaatio pitää **Hae raportit** -toiminnon
poissa käytöstä; backendin sama tarkistus on auktoritatiivinen.
`stopping`-tilassa uutta keskeytyspyyntöä ei lähetetä jokaisella
painalluksella. Tilakysely jatkuu hyväksytyn mallin mukaan.

Kun oman pyynnön tulos on epäselvä, **Tarkista haun tila** tekee
paikallisen GETin. Jos vahvistettu tila on edelleen `running`,
käyttäjä voi pyytää saman operaation keskeytystä uudelleen.
`failed`- tai `stopped`-tuloksen jälkeen uusi haku on käyttäjän
erillinen valinta ja käyttää uutta tunnistetta. Syyn vaatima korjaus
tehdään ensin; mitään automaattista pilvihaun uusintaa ei lisätä.

**Hyväksytty POSTien odotusraja: 5 sekuntia kummallekin**, start ja cancel.
Tämä on clientin yhden pyynnön odotusraja, ei palvelimen vasteaikalupaus,
kirjoitustransaktion määräaika tai todiste pyynnön peruuntumisesta.

- Start rekisteröi omistetun operaation ja palauttaa tilakuvan odottamatta
  pilvi-istunnon selvitystä tai sivuhakua.
- Cancel vahvistaa pysäytyksen ja palauttaa tarvittaessa
  `202 / stopping` odottamatta keskeneräisen transaktion päättymistä.
- Aikarajan, katkoksen tai kelvottoman vastauksen jälkeen luetaan
  tunnetun tunnisteen tila. Hyväksytyt GETin 5 sekuntia ja rajatut
  5 / 10 / 30 sekunnin uusintaluvut säilyvät.
- Myöhäinen POST-vastaus ei ohita uudempaa versiota tai toista
  operaatiota/kontekstia. Pelkkä HTTP-pyynnön sulku ei vapauta
  operaatiota runtime-omistuksesta.
- Puuttuva tila yhden GETin hetkellä ei todista, ettei viivästynyt
  start voisi vielä saapua rekisteröintiin. Siksi puuttuva tulos tai
  timeout ei koskaan käynnistä automaattista POSTia. Rekisteröinti
  tarkistaa kontekstin ja yhden aktiivisen haun rajan juuri työn
  hyväksymishetkellä, myös myöhäisessä pyynnössä.

Säilytysrajan ylittäneille tunnisteille ei luvata ikuista toistonestoa.
Pysyvä journal, uusi yleinen työjono tai rajaton kuittaushistoria ei
kuulu tähän hyväksyttyyn malliin. Kuljetuksen ja runtime-rekisteröinnin
myöhäiset pyynnöt todennetaan ennen toteutuksen hyväksyntää.

Suunnittelussa tunnistettu kilpailu on **A aikakatkaistaan → GET ei löydä A:ta →
käyttäjän uusi B-haku valmistuu → A saapuu rekisteröintiin**.
Kontekstisidonta ja yhden aktiivisen haun tarkistus eivät yksin estä
viimeistä vaihetta. Vanha pyyntö ei saa aloittaa uudemman toiminnon jälkeen
piiloon jäävää hakua. Kuljetuksen tai omistavan rekisteröinnin vanhan
käynnistysaikeen sulkeminen kytketään alla hyväksyttyyn malliin ja todennetaan toteutuksessa;
5 sekunnin UI-aikaraja tai hetkellinen 404 ei ole tällainen mekanismi.
[Hyväksytty käynnistyslupa](fetch-start-admission.md) ratkaisee tämän
kertakäyttöisellä, paikallisella ja lyhytikäisellä mekanismilla.
Suunnittelupäätös on tehty; runtime-kytkentä ja testinäyttö tarvitaan toteutuksessa.

Näkymän piilotus ei peru hakua. Työtilan vaihto, uloskirjautuminen,
palautus ja sulku säilyttävät hyväksytyn elinkaarirajansa.
Epäselvää kirjoitusta ei ratkaista kehottamalla pakkosulkemaan sovellus.
Nykyinen runtime-recovery-menettely omistaa tilanteen, jos selvitys ei onnistu.

## Diagnostiikka, testit ja tämän paketin rajaus

[Tapahtumamatriisi](quality-and-testing.md#haun-hyväksytty-tapahtumasopimus)
erottaa ensisyyn, lisävirheen, epäselvyyden ja vahvistetun lopputuloksen.
Lokitus ei tuota käyttöliittymän tilaa eikä muuta SQLite-tulosta.
Business-audit pysyy raportin omassa transaktiossa.

Tuleva testikokonaisuus tarkistaa molemmat kilpailujärjestykset,
myöhäisen commitin, hallitun rollbackin, aidon lisävirheen ja
pysyvästi epäselvän tuloksen. Ohjattu ajastus todistaa myös kadonneen
ja myöhäisen POST-vastauksen, rekisteröintiin myöhässä saapuvan startin,
toistuvan cancelin, vanhan tilavastauksen ja kontekstin vaihtumisen.
Tietokannan tila, varmistettu laskuri, tekninen syy, lokitapahtumien
määrä, tiukka vastauslukija ja toimistolle näytettävä viesti tarkistetaan erikseen.

Tämä paketti on hyväksytty yhtenä suunnittelupäätöksenä:
lisävirhekenttä ja tila–syy-laajennus, yllä oleva palautematriisi,
POST-odotus sekä linkitetty tapahtuma-/projektiosopimus.
Tarkat runtime-adapterit, yhteisen katalogin kytkentä ja ohjelmiston
testinäyttö jäävät toteutustyöksi. Hakuoperaation suunnittelu ei
vielä ratkaise avoimia pilvikursorin, ylläpidon tai mobiilin sopimuksia.
