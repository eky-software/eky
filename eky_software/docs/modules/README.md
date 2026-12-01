# Moduulidokumenttien yleisohje

Tämä kansio sisältää Eky-järjestelmän moduulikohtaiset kuvaukset.

Moduulidokumentti kertoo, mitä moduuli tekee, mitä se omistaa ja mitä se ei omista.

## Moduulidokumentin tarkoitus

Moduulidokumentti auttaa ihmistä ja AI:ta ymmärtämään moduulin rajat.

AI ei saa keksiä moduulin vastuita omasta päästään.

## Jokaisessa moduulidokumentissa kuvataan

- tarkoitus
- vastuut
- mitä moduuli omistaa
- mitä moduuli ei omista
- tärkeät käsitteet
- suhde muihin moduuleihin
- turvallisuus- ja käyttöoikeushuomiot
- avoimet kysymykset

## Moduulien pääperiaate

Moduuli omistaa oman datansa ja sääntönsä.

Toinen moduuli ei saa muuttaa suoraan toisen moduulin sisäistä dataa.

Moduulien välinen kommunikaatio tehdään hallitusti.

## Dokumentoitavat moduulit

Toteutetut moduulit:

- [customers](customers.md), [backendin AGENTS.md](../../apps/backend/src/modules/customers/AGENTS.md)
- [company-settings](company-settings.md), [backendin AGENTS.md](../../apps/backend/src/modules/companySettings/AGENTS.md)
- [invoicing](invoicing.md), [backendin AGENTS.md](../../apps/backend/src/modules/invoicing/AGENTS.md)
- [Activity](activity.md), [backendin AGENTS.md](../../apps/backend/src/modules/activity/AGENTS.md)
- [Diagnostics](diagnostics.md), [backendin AGENTS.md](../../apps/backend/src/modules/diagnostics/AGENTS.md)

Dokumentoidut myöhemmät moduulit:

- [sales](sales.md): tarjoushallinta, mukaan lukien tarjousten laatiminen ja lähettäminen
- [inventory](inventory.md)
- [work-orders](work-orders.md)
- [work-reports](work-reports.md): hyväksytty raporttidokumentin ja toimistokäsittelyn vastuu; toteutus suunnitteilla
- [reporting](reporting.md)

Työraporttien omistajuuden määrittelee [Work Reportsin vastuudokumentti](work-reports.md).
Desktopin, pilvivälityksen ja Androidin suunnittelu alkaa
[Työraporttien suunnittelukansiosta](../architecture/work-reports/README.md).

Mahdollisia myöhempiä moduuleja:

- sites
- work-entries
- material-entries
- documents
- audit
- integrations
- ai-agents

## Moduulin lisääminen

Lue ennen uuden moduulin, vastuudokumentin tai cross-module-sopimuksen muutosta
[uuden moduulin tarkistuslista](../architecture/new-module-implementation-checklist.md)
ja [integraatiomatriisi](../architecture/module-integration-matrix.md).
Hakemisto reitittää varsinaiseen vastuudokumenttiin, ei korvaa sitä.
Historiallinen ensimmäisen slicen resepti luetaan sen historian tutkimiseen;
nykyisen työn vaatimus tulee semanttiselta omistajalta ja lähimmästä AGENTSista.
Suunnitellut moduulit eivät hyväksy uutta Users/Identity/Membership/Role/Permission-
vaihetta tai kirjoittavaa mobiili-/AI-toimijaa.

Kun uusi moduuli lisätään:

1. lisää dokumentti `docs/modules/`
2. määrittele moduulin vastuut
3. määrittele mitä moduuli ei omista
4. päivitä `module-boundaries.md`
5. päivitä `AGENTS.md`, jos moduuli saa oman merkittävän suunnitelman, toteutusohjeen tai pakollisen lukusäännön
6. lisää tarvittaessa ADR-päätös
7. lisää koodikansioon oma `AGENTS.md`, jos moduuli vaatii erityissääntöjä
