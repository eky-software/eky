# Paikallisen haun käynnistyslupa ja myöhäisen pyynnön esto

**Kokonaisuus hyväksytty 17.11.2026. Ei toteutusta.**
Tämä tarkentaa [hyväksyttyä hakuoperaation sopimusta](local-fetch-contract.md)
ja ratkaisee [päättämisen yhteydessä tunnistetun myöhäisen startin](fetch-finalization.md).
Hyväksyntä kattaa luvan elinkaaren, molemmat paikalliset pyynnöt,
epävarmat vastaukset, käyttöliittymän, diagnostiikan ja tulevan testinäytön.
Myös erillinen valmistelureitti kuuluu tähän hyväksyntään.
[Pilvisivutuksen ja vastaanoton tarkennus](cloud-read-integrity.md)
omistaa pilven sivutuksen käytöksen ja turvallisuussopimusten ehdotukset.

## Tavoite ja rajattu takuu

Pelkkä aktiivisen operaation tarkistus ei riitä: vanha start A voi jäädä
matkalle, A:n tilaluku palauttaa puuttuvan tilan, uusi haku B ehtii
valmistua ja vasta sitten A saapuu. Ilman lisärajaa A voisi aloittaa
käyttäjän kannalta vanhentuneen haun.

Hyväksytty ratkaisu on lyhytikäinen, kertakäyttöinen paikallinen `startPermit`,
joka sidotaan ennen startia sen `operationId`:hen. Uudemman luvan
myöntäminen korvaa aiemman käyttämättömän luvan. Korvattu, kulutettu
tai vanhentunut lupa ei enää rekisteröi uutta hakua, vaikka B:n tulos
olisi jo poistettu muistista. Runtimen vaihto mitätöi vanhat luvat.

Tämä on käyttötapauksen tekninen aloitusehto, ei Firebase-token,
App Check, käyttäjän oikeus tai uusi kirjautuminen. Se ei todista
ihmisen painallusta tai suojaa haitalliselta valtuutetulta rendereriltä.
Nykyiset luotettu toimija, käyttöoikeudet, yritys-/työtilasidonta ja
runtime-portit tarkistetaan edelleen. Valmistelu ei ota yhteyttä pilveen.

Käyttöliittymän viiden sekunnin aikakatkaisu tai näkymästä poistuminen
ei yksin mitätöi backendin lupaa eikä peru matkalla olevaa startia.
Jos vanha start ehtii rekisteröityä ennen luvan korvaamista, vanhenemista
tai kontekstin sulkua, se on oikea rekisteröity operaatio. Uudempi haku
estetään niin kauan kuin vanha on aktiivinen tai kirjoitustulokseltaan
epäselvä, ja sen tilanne selvitetään hyväksytyllä mallilla. Jos A ehti
jo päättyä ennen B:n valmistelua, B saa alkaa uutena käyttäjän hakuna.
Lupa ei poista aiemmin toteutuneita hakuja tai niiden tallennuksia.
Tässä ei luvata verkkopyyntöjen takaisinvetämistä tai painallusten
globaalin aikajärjestyksen tunnistamista.

## Yksi painallus, kaksi paikallista vaihetta

Toimiston käyttäjä painaa edelleen kerran **Hae raportit**. Käyttöliittymä luo uuden
`operationId`:n ja pitää sen sekä nykyisen paikallisen toiminta-aikeen
muistissa. Ensin se pyytää luvan ja vasta kelvollisen, yhä ajankohtaisen
vastauksen jälkeen lähettää startin samalla tunnisteella ja luvalla.

| Vaihe | Hyväksytty sopimus |
| --- | --- |
| Valmistelu | `POST /work-report-fetches/start-permit`, body tasan `{ operationId }`. |
| Luvan vastaus | HTTP 200, tasan `{ operationId, startPermit }`. Tunniste vastaa pyyntöä. |
| Käynnistys | `POST /work-report-fetches`, body tasan `{ operationId, startPermit }`. |
| Rekisteröidyn haun vastaus | Hyväksytty HTTP 202 / 200 ja [kahdeksan kentän tilakuva](local-fetch-contract.md#yhteinen-tilakuva). |
| Tilan selvitys ja peruminen | Nykyiset tunnetun operaation GET, current-GET ja cancel-POST; niihin ei lisätä lupaa. |

Molemmat tunnisteet ovat 36 ASCII-merkin kanonisia UUIDv4-arvoja.
Luvan luo backend kryptografisella satunnaislähteellä; `operationId`:n
luo client sovitusti. Luvan arvon arvaamattomuus ei korvaa paikallista
autentikointia. Yritystä, toimijaa, runtimea, määräaikaa tai asiakkaan
kelloa ei oteta bodyyn. Tuntemattomat kentät hylätään.

Valmistelun ja startin request-body on kumpikin enintään **1 KiB**.
Valmistelun onnistumisvastaus on enintään **4 KiB**; virhekuoren raja on
nykyinen **8 KiB**. Tavuraja valvotaan jo ennen koko bodyn puskurointia
ja jäsentämistä. Valmistelun client-odotus on **5 sekuntia**;
startin ja cancelin sama raja on jo hyväksytty aiemmassa paketissa.
Vastaukset eivät kuulu HTTP-välimuistiin.

Valmisteluvastauksen esimerkki:

```json
{
  "operationId": "d9a212ea-14e2-4a2f-8778-cd1c97f6e2db",
  "startPermit": "48b502bd-9c49-41ac-9a52-03cc8f17b4a1"
}
```

Start käyttää samoja kahta arvoa. Lupaa ei palauteta operaation
tilakuvissa, tallenneta SQLiteen, paikalliseen pysyvään client-varastoon
tai pilveen eikä lisätä raportin JSONiin. Valmistelu ei vielä synnytä
hakuoperaatiota, laskureita tai `running`-tilaa.

## Yksi muistipaikka ja 60 sekunnin elinkaari

Work Reportsin omistavassa backend-runtimessa on enintään yksi nykyinen
lupamerkintä tämän työtilan hakuun. Se sisältää luvan, operaatiotunnisteen,
luotetun toimija-/yritys-/työtila-/runtime-sidonnan ja alkuperäisen määräajan.
Rekisteröityjen operaatioiden hyväksytty säilytys on eri vastuu.

- Lupa on voimassa **60 sekuntia myöntämisestä**, backendin monotonisella
  kellolla. Hetkellä `now >= deadline` se on vanhentunut. Clientin kello
  tai myöhäinen vastauksen lukeminen ei pidennä aikaa.
- Saman kontekstin saman tunnisteen uusi valmistelu palauttaa saman
  vielä voimassa olevan luvan ja alkuperäisen määräajan.
- Eri uuden tunnisteen hyväksytty valmistelu korvaa käyttämättömän luvan.
  Vanha lupa ei palaudu, vaikka uutta lupaa ei koskaan käytettäisi.
- Jo rekisteröityä tunnistetta koskeva valmistelu ei myönnä lupaa eikä
  korvaa toisen haun käyttämätöntä lupaa.
- Aktiivinen tai kirjoitustulokseltaan epäselvä haku estää uuden luvan.
  Rekisteröidylle haulle ei aloiteta rinnakkaista hakua.
- Start kuluttaa luvan samassa atomisessa päätöksessä, jossa uusi
  operaatio rekisteröidään. Käytetty lupa ei palaudu operaation
  valmistuessa, keskeytyessä tai tuloksen poistuessa säilytyksestä.
- Lupa lakkaa myös luotetun kontekstin vaihtuessa tai admission-portin
  sulkeutuessa: uloskirjautuminen, työtilan vaihto, palautus, ylläpito,
  backendin sulku tai uudelleenkäynnistys. Uudelleen avattu portti vaatii
  uuden valmistelun; vanhaa lupaa ei aktivoida uudelleen.

Vanhentunut muistimerkintä voidaan poistaa laiskasti seuraavalla
käsittelykerralla; aikaraja tarkistetaan aina käytettäessä. Erillistä
lupahistoriaa, taulua, siivousajastinta tai pysyvää tombstone-rekisteriä
ei tarvita. Rekisteröidyn haun 15 minuutin työbudjetti alkaa rekisteröinnistä,
eikä käyttämättömän luvan 60 sekuntia kuluta sitä. Luvan vanheneminen
ei pysäytä jo rekisteröityä hakua.

Sama vahvistettu toimija useassa näkymässä jakaa tämän yhden luvan.
Nykyisestä paikallisesta sessiosta ei johdeta todistamatonta ikkuna- tai
käyttäjäeleidentiteettiä. Eri toimijan pyyntö ei korvaa toisen lupaa;
tällainen sidonnan ristiriita torjutaan turvallisesti.
Työtila-/toimijavaihdon luotettu elinkaariraja huolehtii mitätöinnistä.

## Valmistelun ja startin ratkaiseminen

Yhteiset paikalliset session, oikeuden, reitin ja ylläpidon portit sekä
bodyn kokoraja ja skeema tarkistetaan ennen moduulin käsittelyä.
Alla oleva saman operaation palautus ei ohita niitä.

### Valmistelu

1. Jos sama tunniste on oman kontekstin säilytetty operaatio,
   palautetaan HTTP 409 / `WR_FETCH_ALREADY_REGISTERED`.
   Lupamerkintää ei muuteta. Client lukee tämän tunnetun tunnisteen GETillä.
2. Vieraan säilytetyn tunnisteen sidonta palauttaa nykyisen turvallisen
   HTTP 404 / `WR_FETCH_NOT_FOUND`:in. Ei vieraita tietoja eikä lupamuutosta.
3. Toinen aktiivinen tai epäselvä operaatio tuottaa
   HTTP 409 / `WR_FETCH_BUSY`, ilman toisen operaation tunnistetta.
4. Jos nykyinen käyttämätön lupa kuuluu vieraaseen luotettuun kontekstiin,
   palautetaan sama turvallinen `WR_FETCH_NOT_FOUND`, ilman muutosta.
5. Oman saman tunnisteen voimassa oleva lupa palautetaan ennallaan.
   Muuten luodaan uusi lupa ja korvataan vanha oman kontekstin merkintä.

Portti ja konteksti tarkistetaan vielä lopullisessa tilapäätöksessä.
`GET /current` ei myönnä, pidennä, korvaa tai kuluta lupaa.
Valmistelua ei tehdä taustalla näkymän avaamisen tai tilapollauksen vuoksi.

### Start

1. Oma säilytetty operaatiotunniste palauttaa HTTP 200 ja saman nykyisen
   tilakuvan ennen luvan voimassaolotarkistusta. Uutta työtä ei aloiteta
   eikä mahdollista toisen haun käyttämätöntä lupaa kuluteta. Pyynnön
   lupa on silti tyypiltään ja muodoltaan kelvollinen.
2. Vieras säilytetty tunniste palauttaa turvallisen
   `WR_FETCH_NOT_FOUND`:in. Se ei saa tilakuvaa tai uutta operaatiota.
3. Toinen aktiivinen tai epäselvä operaatio palauttaa `WR_FETCH_BUSY`:n.
4. Uutta operaatiota varten tarkistetaan yhdessä nykyinen portti,
   sidonta, operaatiotunniste, luvan arvo ja määräaika. Puuttuva muistimerkintä,
   väärä, vanhentunut, korvattu, kulutettu tai väärään sidontaan kuuluva
   lupa tuottaa HTTP 409 / `WR_FETCH_START_PERMIT_INVALID`.
5. Hyväksyntä kuluttaa luvan, rekisteröi operaation ja varmistaa sille
   taustatyön omistajuuden yhdessä keskeytymättömässä tilapäätöksessä.
   Näiden väliin ei tule `await`:ia. Pilvityö alkaa vasta tämän jälkeen.

Kelvollisen startin hyväksyntä ei voi palauttaa pelkkää lupausta
rekisteröinnistä ja käynnistää myöhemmin omistajatonta työtä.
Jos sisäinen vika osuu luvan kulutukseen, lupa jää käytetyksi;
sitä ei palauteta automaattisesti. Jos operaatio on jo rekisteröity
mutta runnerin käynnistys epäonnistuu, sen virhe julkaistaan hyväksytyn
`failed`-sopimuksen mukaan vahvistetuilla määrillä. Epäselvä hyväksyntä
selvitetään tunnetun tunnisteen GETillä, ei uutena automaattisena startina.

Tunnetun tunnisteen idempotentti palautus toimii hyväksytyn
[60 minuutin / 20 tuloksen säilytyksen](local-api.md#hyväksytty-valmistuneen-haun-tuloksen-säilytys) ajan.
Säilytyksen jälkeen sama jäädytetty vanha start ei saa uutta hakua, koska
sen lupa on kulutettu tai korvattu. Pysyvää kaikkien vanhojen
`operationId`:iden rekisteriä ei kuitenkaan luvata: kokonaan uusi
valmistelu voisi myöhemmin käyttää samanmuotoista tunnistetta.
Sovellus luo jokaiselle uudelle käyttäjän hakuaikeelle uuden UUID:n,
eikä hanki uutta lupaa vanhan jäädytetyn startin uusimiseen.

## Virhekuori ja käyttäjän palaute

Uudet moduulikohtaiset virheet käyttävät nykyistä kuorta
`{ error: string, code: string }`, eivät `context`:ia, lupaa tai
`retryable`-kenttää. Turvallinen englanninkielinen fallback on enintään
160 ASCII-merkkiä ja koodi enintään 64 ASCII-merkkiä.
Käyttäjäteksti valitaan paikallisesta i18n-kartasta.

| HTTP / koodi | Kiinteä fallback | Toimiston seuraava toimi |
| --- | --- | --- |
| 409 / `WR_FETCH_START_PERMIT_INVALID` | `Work report fetch start permit is not valid.` | ”Hakua ei voitu käynnistää. Aloita haku uudelleen.” Uusi haku on erillinen painallus. |
| 409 / `WR_FETCH_ALREADY_REGISTERED` | `Work report fetch is already registered.` | Lue tunnetun operaation tila; älä aloita uudelleen. Tämä on valmistelun vastaus. |
| 409 / `WR_FETCH_BUSY` | Nykyisen vastaussopimuksen fallback. | Selvitä nykyinen haku hyväksytyllä current-/tilaluvulla. Älä yritä uutta startia automaattisesti. |
| 404 / `WR_FETCH_NOT_FOUND` | Nykyisen vastaussopimuksen fallback. | Tilaa tai sidontaa ei voida vahvistaa. Älä paljasta vierasta operaatiota tai rakenna automaattista uusintasilmukkaa. |

Kelvoton body erotetaan vanhentuneesta luvasta nykyisellä 400-rajalla.
Todetusti ennen rekisteröintiä tapahtunut moduulin sulku voi käyttää
`WR_FETCH_UNAVAILABLE`:a; nykyiset session ja ylläpidon portit säilyttävät
omat 401/403/503-vastauksensa. Tuntematon, kelvoton tai katkennut vastaus
ei muutu keksityksi tarkaksi syyksi eikä todista startin jääneen tekemättä.
Virheet eivät paljasta sitä, mikä luvan arvo, toimija tai määräaika olisi oikea.

## Kadonneet vastaukset ja näkymän elinkaari

| Tilanne | Hyväksytty käsittely |
| --- | --- |
| Valmistelu odottaa | Näytä ”Valmistellaan hakua…”. Tämä on vain clientin tila, ei backendin `running`. Estä saman näkymän kaksoispainallus. |
| Valmisteluvastaus katoaa, myöhästyy, on kelvoton tai ylisuuri | Tätä valmistelua seuraavaa startia ei lähetetä. Lopeta sen paikallinen toiminta-aie ja näytä valmistelun epäonnistuminen. Ei automaattista valmistelun tai startin uusintaa. |
| Luvan vastaus saapuu vanhalle toiminta-aikeelle | Hylkää se myös silloin, kun se on syntaktisesti ehjä. Tarkista konteksti, `operationId` ja clientin nykyinen aie ennen startia. |
| Start on jo lähetetty ja vastaus puuttuu | Selvitä tunnettu `operationId` hyväksytyllä GET-mallilla. Älä hanki uutta lupaa tai lähetä startia automaattisesti. |
| Rekisteröidyn operaation tilaluku ei onnistu | Noudata hyväksyttyjä rajattuja GET-uusintoja ja epävarman tilan palautetta. Luvasta ei päätellä operaation tilaa. |
| Näkymä poistuu ennen startin lähettämistä | Mitätöi clientin valmisteluaie ja hävitä sen lupa; myöhäinen vastaus ei enää jatka startiin. Erillistä luvan vapautusreittiä ei tarvita. |
| Start oli jo matkalla näkymästä poistuttaessa | Pyyntöä ei oleteta perutuksi. Näkymään paluu käyttää current-/tunnetun tunnisteen lukua; mahdollinen rekisteröity haku jatkuu hyväksytyn elinkaaren mukaan. |
| Käyttäjä haluaa uuden haun | Uusi painallus, uusi `operationId` ja uusi valmistelu, kun clientin keskeneräinen yritys on selvitetty hyväksytyn mallin mukaan. |
| Lupa vanhenee, mutta start ei ehtinyt rekisteröityä | Turvallinen lupavirhe ja manuaalinen uusi haku. Ei hiljaista uuden luvan hankintaa. |

Clientin timeout on odotuksen raja, ei palvelimen perumiskuittaus.
Kadonnut valmistelu ei itse käynnistä mitään. Kadonnut start voi olla
rekisteröity, joten näitä kahta palautetta ei yhdistetä samaksi väitteeksi.
Paikallinen aie ei lisää palvelimelle epäluotettua ikkunatunnistetta.

### Myöhäinen valmistelu ja hyväksyttävä haitta

A:n hidas valmistelu voi saapua vasta B:n valmistelun jälkeen ja korvata
B:n vielä käyttämättömän luvan. A:n myöhäisen vastauksen client hylkää;
se ei lähetä A:n startia. B:n start voi tällöin saada lupavirheen,
jolloin toimiston käyttäjä aloittaa haun uudelleen käsin.

Tämä on hyväksytyn mallin tietoinen saatavuusraja: myöhästynyt valmistelu voi
aiheuttaa näkyvän uusintatarpeen. Se ei oikeuta hiljaiseen hakukierrokseen.
Jos B on yhä aktiivinen tai kirjoitustulokseltaan epäselvä, sen portti
torjuu A:n valmistelun. Jos B ehti päättyä, A:n vanha start kantaa edelleen vanhaa,
ei A:lle mahdollisesti myöhemmin luotua uutta lupaa.

Tiukkaa usean näkymän painallusjärjestystä tai uusimman käyttäjäaikeen
palvelinpuolista todistamista ei lisätä ensiversioon. Se vaatisi nykyistä
laajemman luotetun järjestys-/toimijamekanismin.

## Sopivuus EKYn rakenteeseen ja turvallinen sulku

Lähteestä tarkistettu 17.11.2026; ei runtime-todennus:

- [Mainin quiescence-portti](../../../apps/desktop/src/main/backendRequestQuiescence.ts)
  erottaa GET/HEAD-luvut mutaatioista.
- [Backendin ylläpitoportti](../../../apps/backend/src/http/profileMaintenance.ts)
  suojaa POSTit business-write-leasella.
- [Paikallisen runtimen luottamusraja](../../../apps/backend/src/http/runtimeTrust.ts)
  muodostaa toimijan palvelinpuolella.
- [Desktopin paikallinen proxy](../../../apps/desktop/src/main/applicationProtocol.ts)
  rajaa reitit ja lisää luotetun session.

Siksi lupa pyydetään POSTilla: sen myöntäminen ja korvaaminen muuttaa
paikallista admission-tilaa. Luvan antavaa GET-reittiä ei luoda.
Moduuli omistaa yksityisen muistirekisterinsä ja tarkistuksensa;
HTTP-adapteri, api-client ja web-feature noudattavat nykyisiä vastuurajoja.
Ei laskutusmoduulin sisäisen token-store-luokan suoraa riippuvuutta,
uutta yleistä lupakehystä tai uutta ulkoista riippuvuutta.

Nykyinen HTTP-pyynnön write-lease ei yksin omista vastauksen jälkeen
jatkuvaa hakua. Toteutuksessa kytketään Work Reportsin admission-sulku,
rekisteröidyn työn pysäytys ja omistettujen kirjoitusten selvityksen
odotus nykyiseen runtime-/työtilan elinkaareen ennen tietokannan sulkua
tai palautusta. Näitä Work Reports -kytkentöjä ei ole vielä toteutettu.

Portin tila ja luotettu konteksti tarkistetaan uudelleen bodyn lukemisen
kaltaisten odotusten jälkeen juuri ennen luvan myöntämistä tai
kulutus–rekisteröintipäätöstä. Aikaisempi request-admission ei saa ohittaa
sittemmin alkanutta sulkua. Portin sulku mitätöi käyttämättömän luvan
heti ja estää uudet valmistelut; rekisteröidyt työt noudattavat
[hyväksyttyä päättämissopimusta](fetch-finalization.md).
Tietokantaa ei suljeta keskeneräisen omistetun kirjoituksen alta.

## Diagnostiikka ja todentaminen

Luvan myöntäminen, korvaaminen ja tavallinen vanheneminen eivät tuota
uutta business-auditia tai erillistä info-tapahtumaa. Myöhäisen
lupapyynnön torjunta ei yksin todista hyökkäystä tai security-havaintoa.
Todellinen paikallisen session/oikeuden rikkominen kuuluu nykyiseen
security-sopimukseen. Aidot tekniset valmistelu-/rekisteröintivirheet
käyttävät omistavaa tyypitettyä HTTP-/runtime-virheketjua.

Hyväksytty HTTP-lokin looginen nimi on `workReportFetch.prepareStart`.
Se ei ole fetch-UUID. Lupaa, fetch-UUID:ta, koko request/response-bodya
tai luotetun sidonnan henkilötietoja ei lisätä lokiin, Diagnosticsiin
tai tukipakettiin. Testit tarkistavat tarkan turvallisen virhekoodin
ja UI erikseen suomenkielisen palautteen.
[Hyväksytty `started`](quality-and-testing.md#haun-hyväksytty-tapahtumasopimus)
syntyy vasta oikeasta rekisteröidystä operaatiosta.
Uutta hakuoperaation tilaa tai erillistä yhdeksättä tapahtumaa ei tarvita.

| Tuleva näyttö | Todistettava ominaisuus |
| --- | --- |
| Kello juuri ennen 60 s rajaa, rajalla ja sen jälkeen | Vain ennen rajaa kelpaava lupa; saman valmistelun vastaus ei pidennä aikaa; clientin seinäkellon muutos ei vaikuta. |
| Kaksi samanaikaista startia | Lupa kulutetaan ja operaatio rekisteröidään kerran; saman oman ID:n toinen vastaus lukee rekisteröityä tilaa. |
| A:n myöhäinen start B:n valmistuttua ja tuloksen poistuttua | A:n korvattu lupa ei saa uutta hakua; ei uutta cloud GETiä tai `started`-tapahtumaa. |
| A rekisteröityy ja päättyy ennen B:n valmistelua | B on sallittu uutena käyttäjän hakuna. Jos A onkin vielä aktiivinen tai epäselvä, B estetään. A:n jo vahvistettuja vaikutuksia ei kumota. |
| Saman ID:n start kulutetulla luvalla / jo rekisteröidyn ID:n valmistelu | Start palauttaa säilytetyn oman tilan; valmistelu palauttaa `WR_FETCH_ALREADY_REGISTERED`; kumpikaan ei kuluta tai korvaa toisen haun lupaa. |
| Myöhäinen A:n valmistelu B:n valmistelun jälkeen | Vanha client-vastaus hylätään; mahdollinen B:n lupavirhe jää näkyväksi, ei automaattista uusintaa. |
| Valmistelun tai startin kadonnut vastaus | Valmistelu ei käynnistä työtä; start selvitetään GETillä; timeout ei muutu onnistuneen perumisen väitteeksi. |
| Kontekstinvaihto, restart ja ylläpito body-odotuksen aikana | Vanha lupa ei rekisteröi työtä; viimeinen portti estää myöhäisen admissionin; ei vieraan tilan vuotoa. |
| Aktiivinen tai epäselvä operaatio | Ei uutta lupaa eikä rinnakkaista hakua; omistettu työ ja kirjoitustulos selvitetään ennen vapautusta. |
| Clientin intentin vaihtuminen, näkymästä poistuminen ja paluu | Ei startia vanhasta valmisteluvastauksesta, ei automaattista POSTia, current-luku ei luo lupaa. |
| Kokoraja, tuntematon kenttä ja väärä HTTP–koodi-pari | 1 KiB request ja 4/8 KiB response suljetusti; ylisuuri body pysähtyy ennen rajoittamatonta puskurointia. |
| Virhe kulutus-/rekisteröintirajassa ja taustatyön käynnistyksessä | Ei omistajatonta työtä tai luvan hiljaista palautusta; tila ja lokit kertovat vain vahvistetun lopputuloksen. |
| Tuotannon composition ja packaged-elinkaari | Oikea reitti, proxy-sallinta, viimeinen portti ja taustatyön sulkukytkentä toimivat yhdessä; yksikkötestin rekisteri ei yksin todista niitä. |

Testit ja diagnostiikan kytkentä rakennetaan tämän toteutuspalan rinnalla
[EKYn valmistumisportin](../../ai/workflow.md#toiminnon-valmistumisportti)
mukaan. Tämä dokumentti ei väitä niiden olevan tehtyjä.

## Hyväksytty päätöspaketti

Kokonaisuutena hyväksyttiin paikallinen POST-valmistelu, yksi
60 sekunnin lupa, sitominen operaatiotunnisteeseen ja luotettuun kontekstiin,
atominen kulutus ja rekisteröinti, kadonneiden vastausten ero, näkyvä
manuaalinen uusinta, elinkaaren portit sekä yllä oleva diagnoosi- ja
testinäyttö. Tietoinen haitta on myöhäisen valmistelun mahdollinen
ylimääräinen uusintatarve. Sovelluskoodia, pilveä tai yhteisiä
runtime-sopimuksia ei muuteta tässä suunnitteluvaiheessa.
