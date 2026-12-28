# Allodial Sheets

A spreadsheet whose files end in `.alsheet`. It is the program for those files in Drive, as [PROGRAMS.md](PROGRAMS.md) describes, and it
also has a page of its own, `web/sheets/index.html`, which works when you open it as a file.

Where Excel and other programs give different results, this one follows Excel.


## The parts

| File | What is in it |
| --- | --- |
| `base.js` `numbers.js` | Errors, names of rows, dates, and how numbers are read and shown |
| `parse.js` `calc.js` | Formulas are read, and turned into functions that work them out. There is no eval |
| `functions.js` `science.js` `money.js` | The functions |
| `file.js` | The file, and how two versions of it are merged |
| `book.js` | An open file, what depends on what, and edits that can be undone |
| `xlsx.js` `csv.js` | Files of other programs, and what Drive asks for without opening a file |
| `ui.js` `chart.js` `grid.js` `field.js` `view.js` `clip.js` `sheets.js` | What you see |
| `sample.js` `page.js` | Only for the page of its own |

Everything down to `csv.js` also loads in Node. A page loads `art.js`, `zip.js` and then these in the order of the table, and
`style.css` before `sheets.css`.


## The file

A file is JSON in UTF-8. The same content is always the same bytes. Keys are sorted, and only what differs from an empty sheet is
written down.

```json
{"allodial":"sheets","version":1,
"styles":{"lOdPHOq":{"format":"$#,##0"}},
"names":{"rate":["Rate","=[loan!$1,$1]"]},
"kept":[["Name of a sheet","Costs"]],
"sheets":{
"1":{"name":"Sales","order":"V","frozen":[1,0],
"rows":{"new":["4+8k3Tq1"],"gone":"7 9-12","size":{"0":38}},
"merged":{"0,0":"3,0"},
"cells":{
"0":{"0":["Month","lOdPHOq"]},
"4+8k3Tq1":{"1":4120,"2":"=SUM([0,.:1,.])"}
}}
}}
```

**Rows and columns** have names that never change. Those of an empty sheet are 0, 1, 2 and so on. One that is put in after row 4 is
called something like `4+8k3Tq1`, which sorts between 4 and 5, so it can be put in on one computer while another one edits row 9.
For each sheet, `rows` and `cols` have

- `new`, those that were put in, and `gone`, the numbers that were deleted
- `at`, for sorted rows. A sorted row keeps its name and gets the place of another one
- `size`, `hidden` and `style`

**A cell** is its value, or `[value, style, note, others]`. A text that starts with `=` is a formula, and one that starts with `'` is a
text that would otherwise look like one. `others` are values that somebody else typed at the same time. Results of formulas aren't in
the file.

**References** in formulas are in brackets, column first. `[1,4]` is a cell, `[1,4:3,9]` a range, `[2:3]` whole columns, `[,4:,9]` whole
rows, and `[id!1,4]` is on another sheet. `$` marks what doesn't move when the formula is copied, and `.` is the row or column of the
formula itself. A formula that can't be read is kept as `=!` and what was typed.

**Styles** are named by their content. They have `bold`, `italic`, `underline`, `strike`, `wrap`, `size`, `font` (`serif` or `mono`),
`color`, `fill`, `align`, `valign`, `indent`, `format` (as in Excel), and `top`, `right`, `bottom` and `left` for borders.

**A sheet** also has `order` (sheets are sorted by it), `frozen` rows and columns, `plain` if the grid is hidden, `tab` for its colour,
`merged`, `filter` and `charts`.


## Merging

`merge(base, one, other)` goes cell by cell, and gives the same bytes whichever side comes first.

- Edits to different cells, rows, columns and sheets all stay.
- If both changed the value of one cell, the one whose text sorts last is shown and the other one goes into `others`. The cell gets a
  red corner, and you can pick the other value there. If one of them emptied the cell, what the other one typed stays.
- Looks are merged by property, so one can make a cell bold while the other one gives it a colour.
- A row, column or sheet that one side deleted stays if the other side typed something in it.
- Of two notes for one cell, both are kept in one note.
- Of two names for a sheet, or two titles for a chart, one shows and the other is under "Left over from merging" in the menu.
- If both sorted, one of the orders is used. Merged cells that would hide something that was typed are taken apart.

Nobody is told whose value it was, as the file doesn't say who typed something.


## Formulas

Numbers have 15 digits as in Excel, dates count from 1900 with the leap day that year never had, and results that are lists fill the
cells next to them. A formula that needs itself gives `#CIRC!`, which Excel shows as a warning and a 0. Only what depends on an edit is
worked out again. A single cell has a limit to what it may cost, and gives an error if it needs more.

These 476 functions are there. Some are only older names of others. What isn't there gives `#NAME?`.

```
ABS ACCRINT ACCRINTM ACOS ACOSH ACOT ACOTH ADDRESS AGGREGATE AMORDEGRC AMORLINC AND ARABIC AREAS ARRAYTOTEXT ASC ASIN ASINH ATAN
ATAN2 ATANH AVEDEV AVERAGE AVERAGEA AVERAGEIF AVERAGEIFS BASE BESSELI BESSELJ BESSELK BESSELY BETA.DIST BETA.INV BETADIST BETAINV
BIN2DEC BIN2HEX BIN2OCT BINOM.DIST BINOM.DIST.RANGE BINOM.INV BINOMDIST BITAND BITLSHIFT BITOR BITRSHIFT BITXOR BYCOL BYROW CEILING
CEILING.MATH CEILING.PRECISE CELL CHAR CHIDIST CHIINV CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST CHITEST CHOOSE
CHOOSECOLS CHOOSEROWS CLEAN CODE COLUMN COLUMNS COMBIN COMBINA COMPLEX CONCAT CONCATENATE CONFIDENCE CONFIDENCE.NORM CONFIDENCE.T
CONVERT CORREL COS COSH COT COTH COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS COUPDAYBS COUPDAYS COUPDAYSNC COUPNCD COUPNUM COUPPCD
COVAR COVARIANCE.P COVARIANCE.S CRITBINOM CSC CSCH CUMIPMT CUMPRINC DATE DATEDIF DATEVALUE DAVERAGE DAY DAYS DAYS360 DB DCOUNT
DCOUNTA DDB DEC2BIN DEC2HEX DEC2OCT DECIMAL DEGREES DELTA DEVSQ DGET DISC DMAX DMIN DOLLAR DOLLARDE DOLLARFR DPRODUCT DROP DSTDEV
DSTDEVP DSUM DURATION DVAR DVARP EDATE EFFECT EOMONTH ERF ERF.PRECISE ERFC ERFC.PRECISE ERROR.TYPE EVEN EXACT EXP EXPAND EXPON.DIST
EXPONDIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FACT FACTDOUBLE FALSE FDIST FILTER FIND FINV FISHER FISHERINV FIXED FLOOR
FLOOR.MATH FLOOR.PRECISE FORECAST FORECAST.LINEAR FORMULATEXT FREQUENCY FTEST FV FVSCHEDULE GAMMA GAMMA.DIST GAMMA.INV GAMMADIST
GAMMAINV GAMMALN GAMMALN.PRECISE GAUSS GCD GEOMEAN GESTEP GROWTH HARMEAN HEX2BIN HEX2DEC HEX2OCT HLOOKUP HOUR HSTACK HYPERLINK
HYPGEOM.DIST HYPGEOMDIST IF IFERROR IFNA IFS IMABS IMAGINARY IMARGUMENT IMCONJUGATE IMCOS IMCOSH IMCOT IMCSC IMCSCH IMDIV IMEXP IMLN
IMLOG10 IMLOG2 IMPOWER IMPRODUCT IMREAL IMSEC IMSECH IMSIN IMSINH IMSQRT IMSUB IMSUM IMTAN INDEX INDIRECT INT INTERCEPT INTRATE IPMT
IRR ISBLANK ISERR ISERROR ISEVEN ISFORMULA ISLOGICAL ISNA ISNONTEXT ISNUMBER ISO.CEILING ISODD ISOMITTED ISOWEEKNUM ISPMT ISREF
ISTEXT KURT LAMBDA LARGE LCM LEFT LEN LET LINEST LN LOG LOG10 LOGEST LOGINV LOGNORM.DIST LOGNORM.INV LOGNORMDIST LOOKUP LOWER
MAKEARRAY MAP MATCH MAX MAXA MAXIFS MDETERM MDURATION MEDIAN MID MIN MINA MINIFS MINUTE MINVERSE MIRR MMULT MOD MODE MODE.MULT
MODE.SNGL MONTH MROUND MULTINOMIAL MUNIT N NA NEGBINOM.DIST NEGBINOMDIST NETWORKDAYS NETWORKDAYS.INTL NOMINAL NORM.DIST NORM.INV
NORM.S.DIST NORM.S.INV NORMDIST NORMINV NORMSDIST NORMSINV NOT NOW NPER NPV NUMBERVALUE OCT2BIN OCT2DEC OCT2HEX ODD OFFSET OR
PDURATION PEARSON PERCENTILE PERCENTILE.EXC PERCENTILE.INC PERCENTRANK PERCENTRANK.EXC PERCENTRANK.INC PERMUT PERMUTATIONA PHI PI
PMT POISSON POISSON.DIST POWER PPMT PRICE PRICEDISC PRICEMAT PROB PRODUCT PROPER PV QUARTILE QUARTILE.EXC QUARTILE.INC QUOTIENT
RADIANS RAND RANDARRAY RANDBETWEEN RANK RANK.AVG RANK.EQ RATE RECEIVED REDUCE REPLACE REPT RIGHT ROMAN ROUND ROUNDDOWN ROUNDUP ROW
ROWS RRI RSQ SCAN SEARCH SEC SECH SECOND SEQUENCE SERIESSUM SHEET SHEETS SIGN SIN SINH SKEW SKEW.P SLN SLOPE SMALL SORT SORTBY SQRT
SQRTPI STANDARDIZE STDEV STDEV.P STDEV.S STDEVA STDEVP STDEVPA STEYX SUBSTITUTE SUBTOTAL SUM SUMIF SUMIFS SUMPRODUCT SUMSQ SUMX2MY2
SUMX2PY2 SUMXMY2 SWITCH SYD T T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TAKE TAN TANH TBILLEQ TBILLPRICE TBILLYIELD TDIST
TEXT TEXTAFTER TEXTBEFORE TEXTJOIN TEXTSPLIT TIME TIMEVALUE TINV TOCOL TODAY TOROW TRANSPOSE TREND TRIM TRIMMEAN TRIMRANGE TRUE
TRUNC TTEST TYPE UNICHAR UNICODE UNIQUE UPPER VALUE VALUETOTEXT VAR VAR.P VAR.S VARA VARP VARPA VDB VLOOKUP VSTACK WEEKDAY WEEKNUM
WEIBULL WEIBULL.DIST WORKDAY WORKDAY.INTL WRAPCOLS WRAPROWS XIRR XLOOKUP XMATCH XNPV XOR YEAR YEARFRAC YIELD YIELDDISC YIELDMAT
Z.TEST ZTEST
```

Not there

- `REGEXTEST`, `REGEXEXTRACT` and `REGEXREPLACE`. A pattern can be made to run for years, and a browser can't stop it.
- `WEBSERVICE`, `IMAGE`, `STOCKHISTORY` and others that need a network. A formula can't reach one.
- `GROUPBY`, `PIVOTBY`, the `CUBE` functions, `GETPIVOTDATA`, `INFO`, `PHONETIC` and the bond functions with odd periods.

`tests/office.mjs` has LibreOffice work out 700 formulas with 453 functions and compares. Excel itself was never run. In 38 of them the
two are known to differ, and what Excel should give was written down by hand. These are the kinds, with LibreOffice 26.2.

| | Here, as in Excel | LibreOffice, in an Excel file |
| --- | --- | --- |
| `SQRT(-1)`, `LN(0)`, `FACT(-1)` | `#NUM!` | `#VALUE!` |
| `ATAN2(0,0)` | `#DIV/0!` | 0 |
| `MROUND(5,-2)` | `#NUM!` | 6 |
| `1&TRUE` | `1TRUE` | `11` |
| `"z"<TRUE` | `TRUE` | `FALSE` |
| `SUM(1,"3")` | 4 | `#VALUE!` |
| `TRUE` in a range | `COUNT` leaves it out | `COUNT` has it |
| `DOLLAR(-1234.567,1)` | `($1,234.6)` | `-$1,234.6` |
| `TEXT(1/3,"General")` | `0.333333333` | `0.333333333333333` |
| `DATE(100,1,1)` | in the year 2000 | `#VALUE!` |
| `WEEKNUM` in the last days of a year | 53 | 1 |
| `PERCENTRANK.INC` | cut off after three digits | rounded |
| `CONVERT(1,"lbm","kg")` | 0.45359237 | 0.453592309748811 |
| `DURATION`, `MDURATION` | 5.99377 in the test | 5.99195 |
| `BINOM.DIST.RANGE`, `IMTAN` and seven more `IM` functions | a result, checked with Python | `#NAME?` |

`BESSELK` is the exception. It gives the exact value, and LibreOffice, and probably Excel too, is a little off from the ninth digit on.

Not compared with LibreOffice are those that change each time (`RAND`, `NOW`, `TODAY` and their kin), those that take a `LAMBDA`, and
`CELL`, `ASC`, `FORMULATEXT`, `HYPERLINK`, `VALUETOTEXT`, `ARRAYTOTEXT`, `TRIMRANGE`, `MODE.MULT` and `PERCENTRANK`.


## Files of other programs

**.xlsx** keeps values, formulas, number formats, looks, sizes, merged cells, frozen rows, names, notes, filters, tables (as plain
cells) and column, bar, line and pie charts. It leaves out pictures, macros, pivot tables, rules that colour cells, lists to choose from,
other kinds of charts, comments with replies, and links to other files. The fonts become plain, serif or typewriter.

**.csv** is read with commas, semicolons or tabs. When it is written, a text that another program would run as a formula gets a `'` in
front. Only the first sheet is written from Drive, and the open one from the page of its own.


## What a file can't do

Everything that comes from a file or is pasted is shown as text and never as markup. A file can be damaged or made to cost a lot, so
there is a limit on how much a formula may work out, on how far apart cells may lie, and on how large an Excel file may become when it
is unpacked. Such a file gives a message.


## What is missing

- Moving rows and columns by dragging, and putting in single cells that push others aside
- Colours that follow a rule, lists to choose from, pivot tables, pictures, links, printing and different looks inside of one cell
- Seeing where others are at the moment
- Charts with two axes, scatter charts, and settings beyond the kind, title and cells
- A formula whose result feeds its own input can show `#SPILL!` where opening the file again shows a value
- Columns can't be sorted from left to right, and there is one filter for each sheet
- Numbers are typed and shown the American way, with a point and commas


## Tests

`node web/sheets/tests/run.mjs` runs all of them, two at a time. They need Node, and Brave or Chromium for those with a page. `office.mjs`
needs LibreOffice and uses a profile of its own.

| | |
| --- | --- |
| `engine.mjs` `speed.mjs` `office.mjs` | Results, how long they take, and LibreOffice |
| `book.mjs` `merge.mjs` `axis.mjs` | Random edits, undone, saved and merged, and small files made to cost a lot |
| `xlsx.mjs` | Excel files and CSV there and back, and bad ones |
| `grid.mjs` `open.mjs` `parts.mjs` `touch.mjs` `hands.mjs` | The page in a browser, by key, mouse and finger, and random commands |
