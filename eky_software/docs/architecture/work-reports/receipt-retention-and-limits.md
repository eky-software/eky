# Kuittausten elinkaari ja paikalliset pyyntökoot

**Säilytys-, selvitysaika- ja pyyntökokorajat hyväksytty 16.11.2026.**
Hyväksyntä kattaa 7 vuorokauden kuittaussäilytyksen, 2 minuutin automaattisen
lukuselvityksen ilman epäselvän kirjoituksen automaattista uusintaa sekä
384 / 64 / 1 KiB:n pyyntörajat. [Sisältötallennuksen malli](content-save.md) säilyy.
[Kohdassa 4 hyväksytty kapasiteetti ja siivous](desktop-storage-and-recovery.md#paikallisen-kuittauksen-vertailu-ja-kapasiteetti)
on sovittu. [Kohdan 5 hyväksytty sulku](desktop-views-and-lifecycle.md#myöhäisen-tallennuspyynnön-sulkeminen)
nimeää myöhäisen kirjoituksen UI-/HTTP-kontrollin.
Kellopoikkeaman aikana syntyvän kuitin suoja uudelleenkäynnistyksen yli hyväksyttiin 25.11.2026.
Dokumentti koskee desktopin paikallisia tallennuksia; pilviraportin säilytys
ja mobiilin lähetysjonon uusinnat ovat eri sopimuksia.
[Paikallisten vastausten ja tallennusvirheiden suunnitelma](local-responses-and-save-errors.md)
on myös hyväksytty. Myös [sisältötallennuksen vastausrakenteet ja virhekoodit](local-response-contract.md)
sekä lisätietojen ja käsittelymerkinnän laajennus on hyväksytty.

## Hyväksytyt rajat

| Asia | Hyväksytty raja |
| --- | --- |
| Onnistuneen paikallisen tallennuksen kuittaus | Säilytä 7 vuorokautta alkuperäisestä onnistuneesta commitista. |
| Automaattinen kadonneen vastauksen selvitys | Enintään 2 minuuttia ensimmäisen tallennuspyynnön lähetyksestä; vain tilan lukemista. |
| Epäselvän kirjoituksen automaattinen uusinta | Ei tehdä ensiversiossa. Uusi kirjoitus edellyttää vanhan tuloksen ratkaisua tai myöhäisen kirjoituksen luotettavaa estoa. |
| Sisältötyöversion koko JSON-pyyntö | Enintään 384 KiB eli 393 216 UTF-8-tavua. |
| Toimiston lisätietojen koko JSON-pyyntö | Enintään 64 KiB eli 65 536 UTF-8-tavua. |
| Käsittelytilan tallennus ja pilvihaun käynnistys | Enintään 1 KiB eli 1 024 UTF-8-tavua kumpikin. |
| Paikalliset GET-luvut ja polussa yksilöidyn pilvihaun keskeytys | Ei request bodya. |

## Kuittauksen säilytys ja siivous

Kuittaus on [hyväksytyn mallin](content-save.md#kuittaustiedon-rajattu-pysyvyys)
minimoitu paikallinen tulostieto. Se osoittaa yhden tallennusoperaation
tuloksen. Siihen ei tallenneta vanhaa raporttitekstiä tai pilvitokenia.
Muuttumattoman sisällön onnistunut tallennus saa saman säilytyskäytännön
kuin muuttunut sisältö.

Seitsemän vuorokautta on ensiversioon hyväksytty käytäntö: kadonnutta
vastausta voi selvittää myös myöhemmin, eikä jokaisesta automaattitallennuksesta
kerry pysyvää kuittausarkistoa. Aika ei perustu mitattuun tuotantokäyttöön
eikä ole raportin tai business-auditin säilytysaika.

- Aika alkaa ensimmäisestä onnistuneesta commitista backendin kirjaamana.
  Kuittauksen lukeminen tai saman onnistuneen pyynnön tuloksen palautus
  ei pidennä säilytystä. Backupin palautus säilyttää alkuperäisen ajan.
- Poista vanhentuneet kuittaukset rajatuissa erissä terveen työtilan
  avauksen jälkeen ja pitkän käyttöjakson aikana enintään kerran
  vuorokaudessa, kun omistava runtime sallii ylläpitokirjoituksen.
  Sovellus ei lupaa tarkkaa poistohetkeä ollessaan suljettuna.
- Siivous koskee vain kuittaustietoa. Se ei poista raporttia, työversiota,
  lisätietoja, käsittelytilaa tai auditia eikä muuta niiden revisioita.
- Kuittaus, jota aktiivisen operaation ratkaisu vielä tarvitsee, suojataan
  siivoukselta. Sen lukeminen ja siivous sovitetaan samaan omistettuun
  elinkaarirajaan; lyhyt siivoustransaktio ei kilpaile palautuksen kanssa.
- Toimisto voi tallentaa myös backendin havaitseman kellopoikkeaman aikana.
  Backend säilyttää kuitin alkuperäisen UTC-ajan ja tallentaa tiedon sen
  suojauksesta samassa SQLite-transaktiossa kuin kuitin. Suoja säilyy
  sovelluksen sulkemisen, uudelleenkäynnistyksen ja varmuuskopiosta palautuksen yli.
  Siivous saa poistaa kuitin vasta, kun alkuperäisestä tallennuksesta voidaan
  luotettavasti osoittaa kuluneen seitsemän vuorokautta. Kellon palautuminen
  oikeaan aikaan ei yksin osoita kuitin ikää. Muiden kuittien normaali
  siivous jatkuu. Käyttöoikeus tarkistetaan jokaisella tallennuksella.
- Siivousvirhe jättää tiedot paikalleen ja näkyy turvallisena teknisenä
  häiriönä. Se ei muuta jo onnistunutta sisältötallennusta epäonnistumiseksi.

Kuittausten enimmäismäärän [hyväksytty kohdan 4 sopimus](desktop-storage-and-recovery.md#paikallisen-kuittauksen-vertailu-ja-kapasiteetti)
on 100 000 työtilaa kohti ja 1 KiB:n looginen tietue.
Tämä on hyväksytty suunnitteluraja, ei mitattu kapasiteetti. Yhteisen kannan ja indeksien todellinen
levytilavaikutus todennetaan toteutuksessa. Jatkuva yksi tallennus 1,8 sekunnissa täyttäisi
sen 50 tallennustunnissa; erillisten tietokokonaisuuksien kirjoitukset
kuluttavat samaa kapasiteettia. Seitsemän päivän käyttömäärää ei siis
todisteta tällä luvulla.

Ennen toteutusta valitaan ja testataan riittävä rivi- ja levybudjetti.
Rajaa ei saa toteuttaa poistamalla voimassa olevia kuittauksia hiljaa.
Jos kapasiteetti estää uuden kuittauksen tallentamisen, uusi muutos ja
sen audit peruuntuvat atomisesti, ja UI säilyttää syötteen.
Vanhojen kuittausten lukeminen ja jo onnistuneen operaation tuloksen
palauttaminen säilyvät mahdollisina. Lopullisen katon vaikutus kaikkiin
kolmeen tallennuskäyttötapaukseen arvioidaan ennen sen hyväksyntää.

## Selvityksen aikaraja ja uusinta

Hyväksytty kaksi minuuttia rajoittaa käyttöliittymän automaattista
odotusta ja tilakyselyjä. Se **ei ole backendin kirjoitusvaltuuden
päättymisaika, transaktion aikakatkaisu tai todiste rollbackista**.

1. Jäädytä pyyntö ja sen tunnisteet hyväksytyn mallin mukaan. Aloita
   yhden tallennusyrityksen yhteinen odotusbudjetti ensimmäisestä lähetyksestä.
2. Jos vastaus katoaa, kysy saman operaation tilaa. Kerrallaan on yksi
   tilakysely; kyselyt harvenevat eivätkä muodosta tiukkaa silmukkaa.
   Yksittäinen uusi tilakysely ei aloita kahden minuutin aikaa alusta.
3. Automaattisesti uusitaan vain lukua. Tuntematonta PUT-tulosta ei
   uusita automaattisesti samalla tai uudella `mutationId`:llä.
4. Kun budjetti täyttyy, lopeta automaattinen kysely ja näytä
   **Tallennusta ei voitu varmistaa**. Säilytä syöte sovelluksen ollessa
   avoinna. **Tarkista tallennus** aloittaa uuden rajatun lukukierroksen;
   se ei lähetä kirjoitusta tai anna vanhalle pyynnölle uutta valtuutta.
5. Uusi sisältöyritys tarjotaan vasta, kun vanhan operaation lopputulos
   on vahvistettu tai sen mahdollinen myöhäinen kirjoitus on varmasti
   estetty. Lue nykyinen sisältö ja revisio; älä vaihda lähtörevisiota
   tai yhdistä käyttäjän syötettä automaattisesti ristiriidan yli.

Odotusbudjetti mitataan saman käyttöjakson monotonisena kuluneena aikana,
ei rendererin antamalla kalenteripäivällä. Työtilan vaihto, palautus
ja runtimen katkeaminen mitätöivät vanhan operaation jatkamisen.
Jo tallennettua kuittausta voidaan silti lukea uudella valtuutetulla
pyynnöllä sen säilytyksen ajan. Kuittaus osoittaa aikaisemman tuloksen,
ei sitä, että sen sisältöversio on edelleen nykyinen.

Jos ensimmäinen kirjoituspyyntö on viivästynyt eikä backend ole vielä
nähnyt sitä, tyhjä tilakysely ei todista kirjoituksen estymistä.
Kahden minuutin kuluminen ei saa vapauttaa poistumissuojaa tai käynnistää
uutta kirjoitusta tässä tilanteessa. Myöskään UI:n fetch-keskeytys ei
ole commitin kumoaminen. Säilytä [hyväksytyn mallin viivästyneen pyynnön esto](content-save.md#kadonnut-vastaus).

Mainin ja backendin myöhäisen komennon [sulkusopimus on hyväksytty kohdassa 5](desktop-views-and-lifecycle.md#myöhäisen-tallennuspyynnön-sulkeminen).
Kontrollin toteutus ja atominen admission todennetaan ennen tallennuksen hyväksyntää.
Se voi hyödyntää omistavan runtimen rajattua operaation sulkemista tai
ennalta myönnettyä kirjoitusvaltuutta; tätä valintaa ei lukita minuuttirajan
sivuvaikutuksena. Backendin ensin näkemästä pyynnöstä alkava ajastin
ei yksin estä vielä saapumatonta ensipyyntöä. Uutta yleistä
operaatiomoottoria ei tarvita tämän suunnittelupalan vuoksi.

Seitsemän päivän kuittaus ei tarkoita seitsemän päivän lupaa uusia
kirjoitusta. Poistettu kuittaus ei tee vanhasta komennosta uutta.
Jos kuittausta tai muuta luotettavaa tulostietoa ei ole, vastaus on
**tuntematon**. Jos poistosta ei jää erillistä näyttöä, API ei saa
väittää varmasti vanhentuneeksi sellaista operaatiota, jota se ei tunne.

## Paikallisten pyyntöjen kokorajat

Taulukon rajat koskevat koko vastaanotettavan JSON-bodyn todellisia
UTF-8-tavuja: sisältöä, rivitunnisteita, revisiota, operaatiotunnistetta,
JSON-rakennetta, escape-merkintöjä ja mahdollista muotoilua.
Kenttä- ja rivirajat ovat samalla voimassa.
[Hyväksytyt sisältörajat](validation-and-limits.md) säilyvät.

### Sisältötyöversion 384 KiB

Mitoitus käyttää 36 ASCII-merkin UUID-tunnisteita ja tiivistä
JSON-esitystä. Varovainen vertailupohja on koko hyväksytty
262 144 tavun pilviraportti, vaikka paikallisesta sisältöpyynnöstä
jäävät pois esimerkiksi alkuperäinen työntekijän viesti ja siirtokentät.

| Lisäys | Tavumäärä |
| --- | ---: |
| `entryId`-kenttä pilkkuineen, enintään 200 riviä | 200 × 49 = 9 800 |
| `materialId`-kenttä pilkkuineen, enintään 500 riviä | 500 × 52 = 26 000 |
| `mutationId`, `expectedRevision` ja `content`-kuori nykyisellä esimerkillä | 122 |
| Varovainen summa | 262 144 + 9 800 + 26 000 + 122 = 298 066 |

384 KiB jättää tästä 95 150 tavua liikkumavaraa. Laskelma on
synteettinen mitoitus, ei toteutetun kuljetuksen ajotodistus.
Lopullinen sarjallistus ja DTO todennetaan rajatapauksilla.

384 KiB on työversion oma hyväksytty kokonaisraja. Pilven 256 KiB ei
automaattisesti ole paikallisen muokattavan sisällön raja.
Myöskään kaikkien yksittäisten kenttien yhtäaikaista enimmäispituutta
ei luvata: 200 kuvausta ja 500 nimikettä, jokainen 5 000 ASCII-merkkiä,
veisi jo 3,5 miljoonaa tavua ennen JSON-rakennetta.
Kokonaisrajan ylittävä syöte säilyy lomakkeella korjattavana, mutta ei tallennu.

### Lisätietojen 64 KiB ja pienet komennot

10 000 UTF-16-koodiyksikön teksti vie JSONissa enintään 60 000 tavua
kuuden tavun escape-esityksellä yksikköä kohti. Nykyistä ehdotusta vastaava
lisätietopyynnön kuori vie noin 128 tavua, joten 65 536 tavuun jää tilaa.
10 000 yksikön kenttäraja tarkistetaan edelleen erikseen; suuri
tavubudjetti ei salli pidempää tekstiä.

Käsittelytilan tavoitearvo ja tallennuksen tunnisteet mahtuvat 1 KiB:iin.
Pilvihaun käynnistys välittää oman operaatiotunnisteensa ja mahtuu
samaan rajaan. Pilven palauttama raporttisivu ei ole tämän paikallisen
käynnistyspyynnön body. GET-luvut ja polussa yksilöity keskeytys ovat
bodyttomia; myös suoraan backendille lähetetty ylimääräinen body torjutaan.

### Tarkistus koko kuljetuksessa

Lähdekoodista tarkistettu 16.11.2026:

- [Electronin yleinen pyyntökatto](../../../apps/desktop/src/main/protocolPolicy.ts)
  on 1 MiB. [Nykyinen proxy](../../../apps/desktop/src/main/applicationProtocol.ts)
  tarkistaa ilmoitetun koon ja todellisen koon koko bodyn lukemisen jälkeen.
- [Backendin yleinen JSON-lukija](../../../apps/backend/src/http/readJsonRequestBody.ts)
  ei itse rajaa tavumäärää. [Laskuluonnoksen reitit](../../../apps/backend/src/modules/invoicing/http/invoiceDraftRoutes.ts)
  käyttävät omia 256 KiB:n, 4 KiB:n ja bodyttoman pyynnön torjuntarajoja.
  Työraportille ei periydy automaattisesti laskutuksen reittirajaa.
- [API-clientin yleinen vastauslukija](../../../packages/api-client/src/http.ts)
  ei määrittele työraportin vastauskattoa.

UI/API-client voi ennakkotarkistaa sarjallistetun pyynnön ja näyttää
ymmärrettävän kokovirheen. Turvaraja toteutetaan uudelleen mainin
transportissa ja backendin reitillä ennen koko JSONin jäsentämistä.
Todellisia tavuja rajoitetaan myös ilman Content-Length-otsaketta ja
väärällä ilmoitetulla pituudella. Mainin nykyinen koko bodyn puskurointi
ei yksin todista tavoiteltua muistirajaa: rajattu lukeminen suunnitellaan
transportin omistajan kanssa. Yleistä 1 MiB:n kattoa ei tarvitse kasvattaa.

Liian suuri pyyntö hylätään turvallisena kokovirheenä ennen
business-muutosta. Raportin tekstiä tai rivejä ei typistetä mahtumaan.
Sisältöä ei kirjoiteta raakamuodossa virheilmoitukseen tai tekniseen lokiin.
Sisältötallennuksen tarkat virhekoodit on hyväksytty [paikalliseen vastaussopimukseen](local-response-contract.md).

Tämän dokumentin lukuarvot koskevat pyyntöjä. Listan, raportin avauksen,
alkuperäisen, tallennuskuittauksen, tilakyselyn ja virheen vastausbudjetit
on hyväksytty erikseen [paikallisten vastausten suunnitelmassa](local-responses-and-save-errors.md).
Niiden mitoitus koskee koko käyttötapauskohtaista JSON-vastausta.
Pilvihaun 1 MiB ei itsessään rajaa näitä paikallisia vastauksia.

## Varmuuskopio, palautus ja testit

Kuittaukset sisältyvät samaan SQLite-snapshotiin raporttitiedon kanssa.
Niille ei tehdä erillistä tiedostoa tai varmuuskopiota.
[Hyväksytty kuittauksen sisältö- ja palautusraja](content-save.md#kuittaustiedon-rajattu-pysyvyys)
sekä [yhteinen backup-sopimus](../local-backup-and-restore-plan.md#sqlite-snapshot)
säilyvät. Snapshot ja siivous käyttävät omistavan runtimen ylläpitorajaa.

Palautus säilyttää kuittausten alkuperäiset ajat ja tarkistaa niiden
muodon, yrityksen, raporttiviitteet ja formaattiversion ennen käyttöä.
Vanha tulosrevisio saa erota nykyisestä. Palautetusta kuittauksesta ei
synny uutta kirjoitusvaltuutta eikä lähetysjonoa.
Vanhentunut kuittaus käsitellään normaalissa hallitussa siivouksessa
vasta onnistuneen palautuksen ja terveen avauksen jälkeen.

Seitsemän päivän säilytys koskee aktiivista tietokantaa. Vanha salattu
varmuuskopio voi yhä sisältää siihen tallennettuja kuittauksia.
Tämä suunnitelma ei muokkaa tai poista käyttäjän vanhoja varmuuskopioita.

Tuleva todentaminen kattaa:

- 7 vuorokauden rajan molemmat puolet, alkuperäisen ajan säilymisen ja kellopoikkeamat
- poikkeaman aikana onnistuneen tallennuksen kuitti SQLite-kannan uudelleenavauksen
  ja ensimmäisen siivouksen jälkeen. Uusi istunto saa alkuperäisen kuitin
  tuloskyselyllä ja täsmäuusinnalla. Aidosti vanhentunut vertailukuitti poistuu,
  ja suojattu kuitti poistuu, kun myös sen säilytysaika on todistettavasti päättynyt.
- kuittauksen lukemisen/uusinnan ilman säilytysajan pidennystä
- siivouksen ilman raportin, revision tai auditin muutosta sekä siivousvirheen
- valittavan kapasiteettikaton, uuden muutoksen atomisen eston ja vanhan tuloksen lukemisen
- 2 minuutin yhteisen budjetin, pelkät GET-uusinnat ja myöhäisen ensipyynnön
- viivästyneen kirjoituksen, uudemman UI-syötteen ja poistumissuojan yhteistoiminnan
- 384 / 64 / 1 KiB:n rajat: yksi tavu alle, täsmälleen rajalla ja yksi yli
- erikoismerkit, emojit, escape-esitykset, rivimäärät ja tunnistekuoren
- väärän tai puuttuvan Content-Length-arvon, rajatun lukemisen ja bodyttomien reittien torjunnan
- synteettisen backup → inspect → restore → restart → compare -ketjun.

Skeeman, kapasiteettikaton ja siivouksen suunnittelumalli on hyväksytty
kohdassa 4. Kellopoikkeaman sovitintesti kerätään toteutuksessa ja
myöhäisen kirjoituksen [sulkusopimus on hyväksytty kohdassa 5](desktop-views-and-lifecycle.md#myöhäisen-tallennuspyynnön-sulkeminen). Paikalliset vastausbudjetit
sekä sisältötallennuksen tarkat vastausrakenteet ja virhekoodit on hyväksytty.
Myös lisätietojen ja käsittelymerkinnän vastaustarkennukset on hyväksytty.
Rajojen hyväksyntä ei aloita toteutusta tai muuta nykyisen laskutuksen rajoja.
