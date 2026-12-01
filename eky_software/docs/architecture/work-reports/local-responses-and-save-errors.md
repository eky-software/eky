# Paikalliset vastaukset ja tallennusvirheet

**Vastauskoot ja tallennusvirheiden käsittely hyväksytty 16.11.2026. Ei toteutusta.**
Hyväksyntä kattaa vastausten tavurajat, virheen turvallisen esittämisen,
syötteen säilymisen sekä selvityksen ja uuden yrityksen erottelun.
[Säilytys-, selvitysaika- ja pyyntökokorajat](receipt-retention-and-limits.md)
sekä [sisältötallennuksen malli](content-save.md) säilyvät.
Myös [sisältötallennuksen tarkat vastausrakenteet ja virhekoodit](local-response-contract.md)
sekä lisätietojen ja käsittelymerkinnän vastaustarkennukset on hyväksytty.
Toteutuskytkentä on vielä avoin. [Listan ja avauksen tarkat lukuvastaukset](local-read-contract.md)
ja alkuperäisen erillisen katselun kuori on hyväksytty.

## Paikallisten vastausten kokorajat

Raja koskee yhden vastauksen koko JSON-bodya UTF-8-tavuina, mukaan lukien
rakenteet, tunnisteet, metatiedot ja escape-esitykset. Se ei koske
pelkästään raporttitekstin merkkimäärää. Pyyntöjen ja pilvihaun rajat
säilyvät omissa sopimuksissaan.

| Vastaus | Hyväksytty enimmäiskoko | Sisältöraja |
| --- | ---: | --- |
| Paikallinen listasivu | 1 MiB eli 1 048 576 tavua | Yhden käsittelyryhmän enintään 100 yhteenvetoriviä ja sivutustiedot. |
| Raportin avaus ja muokkauksen lähtötieto | 768 KiB eli 786 432 tavua | Yksi valittu sisältöversio, alkuperäinen työntekijän viesti, toimiston lisätiedot, käsittelytila, revisiot ja rajatut metatiedot. |
| Alkuperäisen erillinen avaus | 384 KiB eli 393 216 tavua | Alkuperäinen raportti JSON-objektina ja rajatut varmennetut lähdetiedot. |
| Tallennuskuittaus ja sen tuloskysely | 4 KiB eli 4 096 tavua | Operaation tunnisteet, tila ja tulosrevisio; ei raportin sisältöä. |
| Pilvihaun paikallinen käynnistys-, tila- ja keskeytysvastaus | 4 KiB eli 4 096 tavua | Operaation tila, varmistetut laskurit ja rajattu syykoodi. |
| Paikallinen HTTP-virhevastaus | 8 KiB eli 8 192 tavua | Turvallinen koodi ja enintään 20 rajattua kenttävirhettä. |

Onnistunut operaation tilakysely voi kertoa epäonnistuneesta operaatiosta.
Tällainen tilavastaus käyttää 4 KiB:n sopimusta: esimerkiksi vain
turvallinen syykoodi, ei sisäkkäistä kokonaista 8 KiB:n virhelistaa.
Tilakyselyn HTTP-onnistuminen ei ole tallennuksen tai pilvihaun onnistuminen.

### Listan mitoitus

Hyväksytty yhteenvetoprojektio sisältää raportin nimen sekä kohteen nimen
ja osoitteen kokonaisina. Muut rivikentät ovat raporttitunniste,
sisältölähde, käsittelytila ja pilven vastaanottoaika.
Taloyhtiö-/isännöintitoimistotieto säilyy raportin avauksessa; sen
lisääminen listan DTO:hon vaatii tämän mitoituksen uudelleentarkistuksen.
Projektion hyväksyntä ei lukitse lopullista sarakeasettelua.

Kolmen tekstikentän yhteenlaskettu enimmäispituus on
200 + 500 + 500 = 1 200 UTF-16-koodiyksikköä.
Varovainen kuuden tavun JSON-escape yksikköä kohti antaa 7 200 tavua.
Kun yhden rivin muulle rakenteelle ja metatiedoille varataan enintään
2 KiB ja sivun kuorelle 8 KiB, saadaan
100 × (7 200 + 2 048) + 8 192 = **932 992 tavua**.
Synteettinen 100 rivin esimerkki tarkistettiin myös muistissa;
tämä ei ole käyttöliittymän tai kuljetuksen ajotodistus.

Käsittelemättömät ja käsitellyt käyttävät omia sivujaan ja vastauksiaan.
Kaikki-näkymä voi hakea kummankin ryhmän sivun erikseen; kahta
100 rivin ryhmää ei yhdistetä tämän yhden vastauksen budjettiin.
Hyväksytyt 5 / 20 / 50 / 100 ja oletus 20 säilyvät.
Sivua ei lyhennetä salaa tavurajan vuoksi, eikä käyttäjän tekstiä katkaista
API:ssa. Mahdollinen visuaalinen rivittäminen ei muuta tallennettua sisältöä.

Listalle ei palauteta kirjauksia, tarvikerivejä tai viestien tekstejä.
Jos lopullinen listaprojektio ei mahdu rajaan, projektiosta ja budjetista
päätetään ennen toteutusta. Ristiriitaa ei siirretä käyttäjän ratkaistavaksi.

### Avauksen ja alkuperäisen mitoitus

Raportin avaus palauttaa koko työversion, jos se on olemassa, muuten
alkuperäisestä johdetun sisältöosan. Työntekijän viesti ja toimiston
lisätiedot tulevat kumpikin kerran. Alkuperäistä kokonaista raporttia
ei palauteta työversion rinnalla; sille on oma hyväksytty lukukäyttötapaus.
Yhteenveto ei sisällä toista kopiota samoista rivi- tai tarvikenimikkeistä.

Avauksen mitoitusvaraus on sisältöprojektiolle enintään 512 KiB,
molemmille 10 000 koodiyksikön viestikentille enintään 60 000 tavua
kummallekin sekä muulle kuorelle ja metatiedoille 8 KiB:
524 288 + 60 000 + 60 000 + 8 192 = **652 480 tavua**.
768 KiB jättää liikkumavaraa suljetulle DTO:lle.
Tämä ei kasvata hyväksyttyä 384 KiB:n tallennuspyyntörajaa.

Raw-pyynnön koko ei yksin todista luettavan sisältöprojektion kokoa:
numeroiden esityksen muutos, oletuskentät tai toinen JSON-escape-kierros
voisivat kasvattaa sitä. Paikallinen sarjallistus pidetään tiiviinä,
UTF-8-pohjaisena eikä JSON-objektia pakata uudelleen JSON-merkkijonoksi.
Toteutussopimuksen pitää todistaa, että jokainen hyväksytty sisältötallennus
on myöhemmin luettavissa tässä kokonaisbudjetissa. Lukurajaa ei saavuteta
hylkäämällä jälkikäteen kelvollista tallennettua raporttia.

Alkuperäisen oman vastauksen lähtöbudjetti on 256 KiB:n sisältöobjekti
ja 8 KiB kuorelle sekä varmennetuille metatiedoille, yhteensä 270 336 tavua.
384 KiB jättää liikkumavaraa lopulliselle suljetulle siirtosopimukselle.
Tietokannan JSON-teksti jäsennetään ja validoidaan ennen objektina palautusta;
se ei kulje kaksoiseskapoituna merkkijonona.
Rajojen ja vanhojen siirtoversioiden yhteensopivuus todennetaan yhdessä.

## Missä vastaus rajataan

[Nykyinen Electron-proxy](../../../apps/desktop/src/main/applicationProtocol.ts)
välittää business-vastauksen streamin ilman havaittua yleistä tavukattoa.
[API-clientin yleinen JSON-lukija](../../../packages/api-client/src/http.ts)
jäsentää vastauksen ilman omaa tavurajaa. Havainnot tarkistettiin
lähdekoodista 16.11.2026; yllä olevat vastausrajat eivät ole jo toteutettuja.

Ehdotettu sopimus:

- Backend muodostaa vain käyttötapauksen suljetun DTO:n ja mittaa sen
  todelliset sarjallistetut tavut ennen lähettämistä.
- Mainin kuljetus ja API-client käyttävät käyttötapaukseen sidottua
  rajattua lukua ennen JSONin jäsentämistä. Suuri kokonaisbody ei saa
  ensin kasvaa rajatta muistissa ja tulla vasta sitten hylätyksi.
- Content-Length voi antaa aikaisen hylkäyksen, mutta puuttuva tai
  virheellinen otsake ei ohita todellisten tavujen laskemista.
  Budjetti koskee JSONiksi käsiteltäviä tavuja myös silloin, jos
  kuljetuksen sisältökoodausta myöhemmin muutetaan.
- Validoi koko, JSON-muoto, DTO, tunnisteet ja operaation kohdistus.
  Osittaista sivua tai vajaan vastauksen kenttiä ei hyväksytä onnistumiseksi.
- Virhevastauksen 8 KiB:n raja koskee myös tuntematonta tai ei-JSON-vastausta.
  Ylisuuri body keskeytetään turvallisesti eikä sitä kopioida virheolioon
  tai lokiin. Koko, status ja rakenne ratkaistaan omilla tarkistuksillaan.
- Muiden moduulien rajat eivät muutu tämän suunnitelman perusteella.
  Yhteisen kuljetusrajan toteutus sovitetaan sen nykyiseen omistajuuteen.

Tavallisen GET-luvun vastausvirhe jättää avauksen tai listan epäonnistuneeksi.
Se ei käynnistä kirjoitusta tai uuden tallennusoperaation selvitystä.
Mahdollinen aiempi näkymä merkitään vanhentuneeksi; epäonnistumista ei näytetä
tyhjänä raporttina, nollana raporttina tai puuttuvana työversiona.

Tallennusvastauksen liian suuri koko, kelvoton JSON, väärä DTO tai väärä
kuittaustunniste jättää tallennuksen tuloksen epäselväksi. Commit on voinut
jo onnistua. Silloin käytetään [hyväksyttyä kuittauksen selvitystä](content-save.md#kadonnut-vastaus)
ja kahden minuutin lukukierrosta. Vastauksen hylkääminen ei kumoa kirjoitusta.

## Turvallinen virhesopimus

Noudata [EKYn virheenkäsittelyn periaatteita](../error-handling-principles.md).
Work Reportsin sopimus säilyttää turvallisen `error: string` -fallbackin
ja lisää suljetun `code`-arvon. Tarvittaessa mukana ovat
`fieldErrors` ja `fieldErrorsTruncated`. Sisältötallennuksen [tarkat nimet ja vastausmuoto](local-response-contract.md)
on hyväksytty erikseen; koko EKYlle ei luoda uutta virhepakettia.

- Kenttävirheitä palautetaan enintään 20. Yksi kuvaaja on enintään
  256 sarjallistettua tavua ja muu virhekuori enintään 2 KiB.
  20 × 256 + 2 048 = 7 168 tavua mahtuu 8 KiB:n vastaukseen.
- Kuvaaja sisältää vain rajatun kenttäavaimen, virhekoodin ja tarvittaessa
  validoidun työ- tai tarvikerivin tunnisteen. Ei syötettyä arvoa,
  vapaamuotoista kenttäpolkua, raakaa virhettä tai raporttitekstiä.
- Virheellistä rivitunnistetta ei kopioida takaisin. Tällainen virhe
  kohdistetaan turvallisesti lomakkeeseen tai rivitaulukkoon.
- Kun kaikkia kenttävirheitä ei palauteta, `fieldErrorsTruncated` on tosi.
  UI kertoo, että tarkistettavia kohtia on lisää. Kenttävirheiden raja
  ei lyhennä sisällön validointia tai hyväksy lopuista riveistä virheellisiä.
- API-client validoi vastauksen ja kenttäviitteet. Pelkkä nykyinen
  `{ error: string }`, tuntematon koodi tai virheellinen rakenne saa
  turvallisen suomenkielisen fallbackin.
  Raakaa `responseBody`:a tai backendin tekstiä ei näytetä sellaisenaan.
- Koodia ei arvata englanninkielisestä virheviestistä. UI:n tekstit tulevat
  nykyisestä i18n-rakenteesta; domain ei tunne UI-kieltä tai HTTP-statusta.

Virhekoodi kertoo syyluokan, ei yksin koko tallennusoperaation lopputulosta.
Ennen lähettämistä torjuttu lomake on varmasti lähettämätön.
Validoitu, kyseiseen pyyntöön kohdistuva backendin hylkäys voi osoittaa,
ettei tämä pyyntö kirjoittanut. Se ei kuitenkaan poista saman operaation
aiempaa epäselvää pyyntöä tai muuta keskeneräistä tallennusta.

Aikakatkaisu, yhteyskatkos, yleinen 5xx tai virheellinen vastaus eivät
todista rollbackia. Myös levytilavirheen jälkeen pitää erottaa vahvistettu
rollback epäselvästä commitista. Uutta kirjoitusta saa tarjota vasta
hyväksytyn [myöhäisen kirjoituksen eston](receipt-retention-and-limits.md#selvityksen-aikaraja-ja-uusinta)
ja ajantasaisen lähtöversion ehtojen täyttyessä.

## Käyttäjälle näkyvät tallennusvirheet

Viestit kuvaavat hyväksytyn käyttäjäpalautteen nykyiseen suomenkieliseen UI-tekstikarttaan.
Palaute kertoo aina, koskeeko se raportin sisältöä, Toimiston lisätietoja
vai käsittelymerkintää. Yhden osan onnistuminen ei kuittaa toisen osan virhettä.

| Tilanne | Sovittu käyttäjäpalaute | Käyttäjän seuraava toiminto |
| --- | --- | --- |
| Kelvoton kenttä tai keskeneräinen arvo | **Tarkista merkityt kentät.** Kentän kohdalla esimerkiksi **Anna tunnit enintään kahdella desimaalilla.** | Korjaa kenttä. Muuttunut kelvollinen syöte voi jatkaa automaattitallennusta, kun aikaisempi operaatio on ratkaistu. |
| Pyynnön kokonaiskoko ylittyy | **Työraportti on liian suuri tallennettavaksi. Lyhennä tekstejä tai vähennä rivejä.** Lisätiedoille käytetään kenttään sopivaa viestiä. | Muokkaa sisältöä. Ohjelma ei lyhennä tai poista tietoja itse. |
| Lähtöversio on vanhentunut | **Raportista on uudempi tallennus. Kirjoittamasi muutokset ovat edelleen näkymässä.** | **Katso tallennettu versio** lukee nykytilan hävittämättä syötettä. Käyttäjä ratkaisee muutokset; automaattista yhdistelyä tai ylikirjoitusta ei tehdä. |
| Sama operaatiotunniste sisältää eri pyynnön | **Tallennusta ei voitu yhdistää tähän muokkaukseen. Muutoksesi ovat edelleen näkymässä.** | **Tarkista tallennus**. Ohjelma ei kierrä virhettä vaihtamalla tunnistetta. |
| Paikallinen oikeus puuttuu | **Sinulla ei ole oikeutta muokata tätä työraporttia.** | Muokkaus pysäytetään; oikeus selvitetään. Google-kirjautumista ei tarjota paikallisen muokkauksen yleiseksi korjaukseksi. |
| Paikallinen istunto tai työtilayhteys katkeaa | **Yhteys paikalliseen sovellukseen katkesi. Tallennusta ei voitu varmistaa.** | **Tarkista tallennus**, kun paikallinen yhteys on jälleen käytettävissä. Uutta kirjoitusta ei tehdä väärään työtilaan. |
| Raporttia ei löydy tai se ei kuulu valtuutettuun yritykseen | **Työraporttia ei voitu avata tässä työtilassa.** | Säilytä saman työtilan syöte, selvitä oikea raportti ja noudata poistumissuojaa. Eri yrityksen olemassaoloa ei paljasteta. |
| Runtime estää varmasti uuden kirjoituksen huollon tai palautuksen vuoksi | **Tallennus ei ole juuri nyt käytettävissä. Muutoksesi odottavat tässä näkymässä.** | Odota toiminnon päättymistä. **Yritä uudelleen** vasta, kun vanha pyyntö on ratkaistu ja oikea työtila sekä lähtöversio on vahvistettu. |
| Paikallinen kirjoitus epäonnistui ja rollback on vahvistettu | **Muutoksia ei saatu tallennettua. Ne ovat edelleen tässä näkymässä.** Varmennetussa levytilapulassa lisäksi **Tarkista laitteen vapaa tila.** | **Yritä uudelleen** vasta, kun syy on korjattu ja uuden yrityksen ehdot täyttyvät. |
| Tulos on epäselvä tai kuittaus kelvoton | Aluksi **Tallennuksen tulosta selvitetään…**, kahden minuutin jälkeen **Tallennusta ei voitu varmistaa.** | **Tarkista tallennus** tekee vain lukua. Syöte ja poistumissuoja säilyvät. |

**Yritä uudelleen** on kirjoittava toiminto vain varmasti ratkaistussa
tilanteessa. **Tarkista tallennus** on lukeva toiminto eikä lupaa,
että aiempi kirjoitus voidaan turvallisesti toistaa.
Tuntematon virhe käyttää epäselvän tuloksen palautetta, jos kirjoitus
on voinut lähteä. Yleinen virheviesti ei väitä, että tiedot varmasti
jäivät tallentamatta tai ovat varmasti tallessa.

Paikallisen muokkauksen virhe ei kehota lähettämään raporttia uudelleen
mobiilista tai hakemaan sitä pilvestä toimiston muutosten palauttamiseksi.
Pilven alkuperäinen ei sisällä toimiston paikallisia korjauksia.

## Virheen kohdistus ja käyttöliittymän säilyminen

Kenttävirhe sidotaan tallennuksen jäädytettyyn pyyntöön, raporttiin,
työtilaan ja pysyviin rivitunnisteisiin. Taulukon nykyinen indeksi ei
kelpaa kohdistukseen. Jos käyttäjä ehti korjata kentän tai poistaa rivin,
vanha vastaus ei merkitse uutta arvoa virheelliseksi.
Tarvittaessa virhe näytetään tallennuskerran yleispalautteena ja
uusin syöte validoidaan erikseen. Vanha vastaus ei kuittaa sitä tallennetuksi.

Samaa backendissä hylättyä muuttumatonta pyyntöä ei lähetetä uudelleen
automaattitallennussilmukassa. Uusi syöte tai käyttäjän turvalliseksi
varmistettu uusi yritys muodostaa uuden tallennusaikeen. Vanhentunutta
revisiota ei vaihdeta huomaamatta tuoreeksi.

Virhe pysyy näkyvissä kyseisen tallennusosan yhteydessä, kunnes se on
ratkaistu tai korvattu uudella ajantasaisella tilanteella. Pelkkä
hetkellinen toast ei riitä. Tietoa ei hävitetä automaattisella sivun
uudelleenlatauksella, lomakkeen nollauksella tai sovelluksen uudelleenkäynnistyksellä.

Säilyminen tarkoittaa avoimen saman työtilan muokkaustilaa; se ei lupaa
levylle tallentamatonta luonnosta kaatumisen yli. Syötettä ei saa näyttää
toisen yritystyötilan puolella. Työtilan vaihto ja palautus noudattavat
nykyistä elinkaarisopimusta, eivät virhenäkymän omaa oikopolkua.

Noudata [yhteistä toimintopalautteen sopimusta](../ui-design-system-roadmap.md).
Käytä nykyisiä viesti- ja odotustilaprimitiivejä niiden omistajuuden mukaan.
Tilakysely ei siirrä fokusta eikä toista samaa hälytystä jokaisella kierroksella.
Kenttävirhe liittyy kenttään ohjelmallisesti, ja käyttäjän valitsema
virhekohtaan siirtyminen toimii näppäimistöllä. Värin lisäksi tarvitaan teksti.
Katso tallennettu versio -toiminnon tarkka esitystapa päätetään
näkymäsopimuksessa; se ei saa korvata tallentamatonta muokkauspohjaa.

## Diagnostiikka ja toteutuksen testit

[Diagnostiikka- ja testaussuunnitelma](quality-and-testing.md) säilyy.
Tekniseen lokiin kuuluu vain sovitun katalogin turvallinen käyttötapaus,
vaihe ja syykoodi. Sinne ei kopioida raporttia, viestiä, kenttäarvoa,
rivitunnisteita, kuittaustiivistettä, raakaa vastausta tai poikkeusta.
Käyttäjälle yksinkertaistettu palaute ei saa hävittää turvallista teknistä
syyluokkaa ennen nykyiseen lokitusketjuun kytkemistä.
Lokitushäiriö ei muuta onnistunutta tallennusta epäonnistumiseksi.

Tulevat testit kattavat:

- jokaisen vastausrajan alituksen, täsmärajan ja ylityksen sekä puuttuvan/väärän Content-Length-arvon
- 100 rivin sivun, kaksi erillistä käsittelyryhmää ja ääritapauksen tekstikentät
- hyväksytyn enimmäistallennuksen uudelleenavauksen viesteineen ja vanhan siirtoversion alkuperäisen
- kelvottoman JSONin, väärän DTO:n tai tunnisteen sekä katkenneen ja ylisuuren tallennuskuittauksen
- 20 kenttävirheen rajan, osittaisuusmerkinnän sekä väärän tai vieraan rivitunnisteen torjunnan
- ennen vastausta korjatun, järjestetyn tai poistetun rivin ja myöhemmän UI-syötteen
- hylätyn pyynnön autosave-silmukan eston ja tilakyselyn epäonnistumisen ilman kirjoitusuusintaa
- vahvistetun rollbackin erottamisen epäselvästä commitista ja myöhäisen kirjoituksen poistumissuojan
- eri yrityksen/puuttuvan raportin saman turvallisen vastauksen ja paikallisen oikeuden eston
- suomenkielisen fallbackin, pysyvän virhepalautteen, fokuksen ja näppäimistötoiminnot
- nykyisen business-auditin atomisuuden sekä turvallisen diagnostiikkaprojektion.

Vastausrajat ja tallennusvirheiden käsittely on hyväksytty.
Myös [sisältötallennuksen DTO:t, kenttä- ja syykoodit sekä paikalliset HTTP-statukset](local-response-contract.md)
sekä lisätietojen ja käsittelymerkinnän vastaukset on hyväksytty.
Myös [listan ja avauksen lukuvastaukset](local-read-contract.md) on hyväksytty.
Myös [alkuperäisen erillinen katselu](local-read-contract.md#alkuperäisen-erillinen-katselu) on hyväksytty.
[Listapyynnöt](local-list-query.md) sekä [PDF:n käyttöpolku ja toteutuslinja](pdf-and-print.md)
on hyväksytty. [PDF-sopimus](pdf-preview-contract.md) määrää PDF-binäärin kokorajan. [Desktopin näkymät ja elinkaari](desktop-views-and-lifecycle.md) määrittää katselun ja myöhäisen kirjoituksen sulkemisen.
Toteutuksen lähtörevisio, schema- ja palautuskytkentä sekä paketoitu
todennus ovat edelleen erillisiä toteutusportteja.
