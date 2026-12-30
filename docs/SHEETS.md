# Allodial Sheets

A spreadsheet whose files end in `.alsheet`. It is the program for those files in Drive, as [PROGRAMS.md](PROGRAMS.md) describes, and it
also has a page of its own, `web/sheets/index.html`, which works when you open it as a file.

Where Excel and other programs give different results, this one follows Excel.


## The parts

| File | What is in it |
| --- | --- |
| `base.js` `numbers.js` | Errors, names of rows, dates, and how numbers are read and shown |
| `parse.js` `calc.js` | Formulas are read, and turned into functions that work them out. There is no eval |
| `functions.js` `science.js` `money.js` `regex.js` `pivot.js` | The functions |
| `file.js` | The file, and how two versions of it are merged |
| `book.js` `things.js` | An open file, what depends on what, edits that can be undone, and what lies over the cells |
| `excel.js` `xlsx.js` `csv.js` | Files of other programs, and what Drive asks for without opening a file |
| `ui.js` `chart.js` `grid.js` `field.js` `view.js` `clip.js` `sheets.js` `panels.js` `tools.js` `print.js` | What you see |
| `sample.js` `page.js` | The templates, and the page of its own |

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

**A sheet** also has `order` (sheets are sorted by it), `frozen` rows and columns, `plain` if the grid is hidden, `tab` for its color,
`merged`, `filter` and `charts`.

**What lies over the cells** has a group for each kind, and each thing in it has a name that never changes.

- `rules`, the colors, bars and icons that follow the values
- `checks`, what may be typed, lists to choose from and boxes to tick
- `tables`, with a header, stripes, totals and filters
- `views`, filters that only show for whoever opens them
- `guards`, areas that ask before they are changed
- `talks`, comments with replies
- `page`, how the sheet is printed

`level` in `rows` and `cols` says how deep in a group a row is, and the style `rotate` turns a text. A file that uses any of these has
`"version":2`. Every other file still says 1, so older copies of Sheets open it. They refuse a newer one with a message and leave it as it is.


## Merging

`merge(base, one, other)` goes cell by cell, and gives the same bytes whichever side comes first.

- Edits to different cells, rows, columns and sheets all stay.
- If both changed the value of one cell, the one whose text sorts last is shown and the other one goes into `others`. The cell gets a
  red corner, and you can pick the other value there. If one of them emptied the cell, what the other one typed stays.
- Looks are merged by property, so one can make a cell bold while the other one gives it a color.
- A row, column or sheet that one side deleted stays if the other side typed something in it.
- Of two notes for one cell, both are kept in one note.
- Of two names for a sheet, or two titles for a chart, one shows and the other is under "Left over from merging" in the menu.
- If both sorted, one of the orders is used. Merged cells that would hide something that was typed are taken apart.
- Tables, rules, comments and the like are merged part by part, so one can change the color of a rule while the other one gives it more cells.
  One that a side took away stays if the other side changed it.

When three people's edits are merged two at a time, every order gives the same file as long as nobody sorts or takes rows, columns or
sheets away. If somebody does, a size or a look can depend on the order. Nothing that was typed is lost, and once the results meet they are the same again.

Nobody is told whose value it was, as the file doesn't say who typed something.


## Formulas

Numbers have 15 digits as in Excel, dates count from 1900 with the leap day that year never had, and results that are lists fill the
cells next to them. A formula that needs itself gives `#CIRC!`, which Excel shows as a warning and a 0. Only what depends on an edit is
worked out again. A single cell has a limit to what it may cost, and gives an error if it needs more.

These 484 functions are there. Some are only older names of others, and `PIVOT` is our own, which Excel doesn't know. What isn't there gives `#NAME?`,
or in a file from Excel the value it had last.

```
ABS ACCRINT ACCRINTM ACOS ACOSH ACOT ACOTH ADDRESS AGGREGATE AMORDEGRC AMORLINC AND ARABIC AREAS ARRAYTOTEXT ASC ASIN ASINH ATAN
ATAN2 ATANH AVEDEV AVERAGE AVERAGEA AVERAGEIF AVERAGEIFS BASE BESSELI BESSELJ BESSELK BESSELY BETA.DIST BETA.INV BETADIST BETAINV
BIN2DEC BIN2HEX BIN2OCT BINOM.DIST BINOM.DIST.RANGE BINOM.INV BINOMDIST BITAND BITLSHIFT BITOR BITRSHIFT BITXOR BYCOL BYROW
CEILING CEILING.MATH CEILING.PRECISE CELL CHAR CHIDIST CHIINV CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST CHITEST
CHOOSE CHOOSECOLS CHOOSEROWS CLEAN CODE COLUMN COLUMNS COMBIN COMBINA COMPLEX CONCAT CONCATENATE CONFIDENCE CONFIDENCE.NORM
CONFIDENCE.T CONVERT CORREL COS COSH COT COTH COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS COUPDAYBS COUPDAYS COUPDAYSNC COUPNCD
COUPNUM COUPPCD COVAR COVARIANCE.P COVARIANCE.S CRITBINOM CSC CSCH CUMIPMT CUMPRINC DATE DATEDIF DATEVALUE DAVERAGE DAY DAYS
DAYS360 DB DCOUNT DCOUNTA DDB DEC2BIN DEC2HEX DEC2OCT DECIMAL DEGREES DELTA DEVSQ DGET DISC DMAX DMIN DOLLAR DOLLARDE DOLLARFR
DPRODUCT DROP DSTDEV DSTDEVP DSUM DURATION DVAR DVARP EDATE EFFECT EOMONTH ERF ERF.PRECISE ERFC ERFC.PRECISE ERROR.TYPE EVEN EXACT
EXP EXPAND EXPON.DIST EXPONDIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FACT FACTDOUBLE FALSE FDIST FILTER FIND FINV FISHER
FISHERINV FIXED FLOOR FLOOR.MATH FLOOR.PRECISE FORECAST FORECAST.LINEAR FORMULATEXT FREQUENCY FTEST FV FVSCHEDULE GAMMA GAMMA.DIST
GAMMA.INV GAMMADIST GAMMAINV GAMMALN GAMMALN.PRECISE GAUSS GCD GEOMEAN GESTEP GROUPBY GROWTH HARMEAN HEX2BIN HEX2DEC HEX2OCT
HLOOKUP HOUR HSTACK HYPERLINK HYPGEOM.DIST HYPGEOMDIST IF IFERROR IFNA IFS IMABS IMAGINARY IMARGUMENT IMCONJUGATE IMCOS IMCOSH
IMCOT IMCSC IMCSCH IMDIV IMEXP IMLN IMLOG10 IMLOG2 IMPOWER IMPRODUCT IMREAL IMSEC IMSECH IMSIN IMSINH IMSQRT IMSUB IMSUM IMTAN
INDEX INDIRECT INT INTERCEPT INTRATE IPMT IRR ISBLANK ISERR ISERROR ISEVEN ISFORMULA ISLOGICAL ISNA ISNONTEXT ISNUMBER ISO.CEILING
ISODD ISOMITTED ISOWEEKNUM ISPMT ISREF ISTEXT KURT LAMBDA LARGE LCM LEFT LEN LET LINEST LN LOG LOG10 LOGEST LOGINV LOGNORM.DIST
LOGNORM.INV LOGNORMDIST LOOKUP LOWER MAKEARRAY MAP MATCH MAX MAXA MAXIFS MDETERM MDURATION MEDIAN MID MIN MINA MINIFS MINUTE
MINVERSE MIRR MMULT MOD MODE MODE.MULT MODE.SNGL MONTH MROUND MULTINOMIAL MUNIT N NA NEGBINOM.DIST NEGBINOMDIST NETWORKDAYS
NETWORKDAYS.INTL NOMINAL NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NORMDIST NORMINV NORMSDIST NORMSINV NOT NOW NPER NPV
NUMBERVALUE OCT2BIN OCT2DEC OCT2HEX ODD OFFSET OR PDURATION PEARSON PERCENTILE PERCENTILE.EXC PERCENTILE.INC PERCENTOF PERCENTRANK
PERCENTRANK.EXC PERCENTRANK.INC PERMUT PERMUTATIONA PHI PI PIVOT PIVOTBY PMT POISSON POISSON.DIST POWER PPMT PRICE PRICEDISC
PRICEMAT PROB PRODUCT PROPER PV QUARTILE QUARTILE.EXC QUARTILE.INC QUOTIENT RADIANS RAND RANDARRAY RANDBETWEEN RANK RANK.AVG
RANK.EQ RATE RECEIVED REDUCE REGEXEXTRACT REGEXREPLACE REGEXTEST REPLACE REPT RIGHT ROMAN ROUND ROUNDDOWN ROUNDUP ROW ROWS RRI RSQ
SCAN SEARCH SEC SECH SECOND SEQUENCE SERIESSUM SHEET SHEETS SIGN SIN SINH SKEW SKEW.P SLN SLOPE SMALL SORT SORTBY SPARKLINE SQRT
SQRTPI STANDARDIZE STDEV STDEV.P STDEV.S STDEVA STDEVP STDEVPA STEYX SUBSTITUTE SUBTOTAL SUM SUMIF SUMIFS SUMPRODUCT SUMSQ
SUMX2MY2 SUMX2PY2 SUMXMY2 SWITCH SYD T T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TAKE TAN TANH TBILLEQ TBILLPRICE
TBILLYIELD TDIST TEXT TEXTAFTER TEXTBEFORE TEXTJOIN TEXTSPLIT TIME TIMEVALUE TINV TOCOL TODAY TOROW TRANSPOSE TREND TRIM TRIMMEAN
TRIMRANGE TRUE TRUNC TTEST TYPE UNICHAR UNICODE UNIQUE UPPER VALUE VALUETOTEXT VAR VAR.P VAR.S VARA VARP VARPA VDB VLOOKUP VSTACK
WEEKDAY WEEKNUM WEIBULL WEIBULL.DIST WORKDAY WORKDAY.INTL WRAPCOLS WRAPROWS XIRR XLOOKUP XMATCH XNPV XOR YEAR YEARFRAC YIELD
YIELDDISC YIELDMAT Z.TEST ZTEST
```

Not there

- In `REGEXTEST`, `REGEXEXTRACT` and `REGEXREPLACE`, looking ahead or behind and referring back to a group. The browser's own patterns can be
  made to run for years, so these are read by code of our own whose time only grows with the text.
- `WEBSERVICE`, `IMAGE`, `STOCKHISTORY` and others that need a network. A formula can't reach one.
- The `CUBE` functions, `GETPIVOTDATA`, `INFO`, `PHONETIC` and the bond functions with odd periods.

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
`PIVOT`, `CELL`, `ASC`, `FORMULATEXT`, `HYPERLINK`, `VALUETOTEXT`, `ARRAYTOTEXT`, `TRIMRANGE`, `MODE.MULT` and `PERCENTRANK`.


## What you type

A number that would lose something stays the text you typed. That is so for a zero in front of another digit (`007`, `00`, `0123.45`,
`030 12/34`), for more than 15 digits before the point (cards, accounts), and for a `+` with seven or more digits after it. Typing, pasting
and text files agree on this. `0`, `0.5`, `-0.5`, `05%` and `08:30` are numbers as before, and digits after the point are rounded to 15. In
a cell whose format shows it just so, such as `01234` with `00000`, it is the number. Where a rule asks for a number, `05` is 5. `0,5` is
a text, as numbers are typed the American way.

Such a text is treated as Excel treats it, and files from before give the same results as before.

| | With `007` in A1 |
| --- | --- |
| `SUM`, `AVERAGE`, `COUNT`, `MAX` and the like | leave it out |
| `A1+1`, `A1*1`, `VALUE(A1)` | take it as 7 |
| `A1=7` | `FALSE`. `A1="007"` is `TRUE` |
| `VLOOKUP`, `XLOOKUP`, `MATCH` | find it by `"007"`, not by 7 |
| `COUNTIF`, `SUMIF` | match it with 7 and with `"007"` |
| Sorting | puts it after all numbers, character by character |

A sum that leaves out such a text says so. You get a message when you type the sum or the text, a button in the bar while the cell is
selected, and a count at the bottom next to the sum. The message and the button can turn it into a number, and so can *Turn into a number* in the
menu of the cell and *Turn texts into numbers* among the tools. Texts of more than 15 digits stay texts, because digits would be lost.

`1-2`, `Jan 5` and `3/2020` become days, with this year or the first of the month added. If you didn't mean that, the first undo gives back
exactly what you typed, as a text, and the second one takes it away. A date with a day, a month and a year is one step.


## Files of other programs

**.xlsx** keeps values, formulas, number formats, looks, sizes, merged cells, frozen and grouped rows, names, notes, comments with replies,
filters, tables, colors by rule, lists and checks, small charts in cells, page settings and charts. A pivot table goes out as its values, a histogram
as plain bars, and some icons as others that Excel has. Guards stay behind. The fonts become plain, serif or typewriter.

`Sheets.imports.xlsx(bytes, name, { left })` puts into the list `left`, in a few words each, what an Excel file has that isn't in the sheet
or works differently here, such as "macros", "2 pivot tables, now plain cells" or "the function CUBEVALUE, shown as its last value". It has at
most 12 entries, with what matters most first, and is empty for a file where nothing is lost. Without `left` the sheet is the same.
The page of its own shows the list after opening. It tells about

- macros, functions that aren't here, formulas that can't be read or that link to other files, what-if tables, names that mean
  something else on another sheet, and counting with rounded numbers
- pivot tables, slicers, kinds of charts that aren't here, pictures, text boxes, drawings, embedded files and buttons
- hidden sheets, which can be seen here, and locked ones
- connections to other data, live data such as stocks, links in cells, and different looks inside of one cell
- rules, checks and filters that couldn't be read, symbol fonts, hints, dialog sheets, scenarios, a text of one's own above or below printed
  pages, sheets from right to left, diagonal lines and signatures

It doesn't tell about fonts, about parts of a chart that are left out, about small differences in looks, or about results that differ from Excel's.

A formula that can't be worked out here keeps the value it had last, if the file has one. It is a plain value then, and writing the file for
Excel again doesn't bring the formula back. A locked sheet comes in with a guard on its locked cells, which asks before you change them and knows
no password. If whole rows or columns of it are unlocked, it is open. A sheet with only a chart becomes a sheet with that chart, tick
boxes stay tick boxes, and a gradient becomes its first color.

**.csv** shows you first how it will be read, and you can change what is between the cells, the letters and the kind of each column. Zeros in
front and long numbers stay as they are. If a date can be read two ways, it says so. When it is written, a text that another program would run
as a formula gets a `'` in front. Only the first sheet is written from Drive, and the open one from the page of its own.


## What a file can't do

Everything that comes from a file or is pasted is shown as text and never as markup. A file can be damaged or made to cost a lot, so
there is a limit on how much a formula may work out, on how far apart cells may lie, and on how large an Excel file may become when it
is unpacked. Such a file gives a message.

A sheet with 20,000 rows of five cells, three of them formulas, opens in about 0.4 s the first time and 0.15 s after that. What you type shows after about 18 ms, and the page then holds 44 MB. The table in `PROGRAMS.md` is from before a formula that goes down a column was read only once, so it has 1.0 s for the first opening.


## Edits while a filter is on

An edit of many cells changes only the rows that the filter shows. That goes for pasting, cutting, deleting, filling, typing with Ctrl+Enter,
looks, sorting, replacing all, inserting and deleting rows, and the tools that work on what you have selected. It is the same for the filter
of a sheet, of a table and of a view of your own. If there is a message, it says how many rows were left out.

- What you paste goes into the rows that are shown, one after the other. So do cells that you cut, and formulas that used them follow
- Filling goes on with the series from one shown row to the next
- Cells can't move up or down past rows that a filter hides, and can't be merged over them. You get a message and nothing changes
- The look of a whole column is kept for the column if no hidden row would show it. Otherwise only the shown rows with something in the sheet
  get it, and rows further down don't
- A rule or a check is put on the shown rows, unless that takes more than 1,000 pieces. Filling and pasting carry rules along for up to 200
- A formula typed into an empty column of a table fills the shown rows
- Inserting, deleting or moving a whole column takes all of its cells, and a guard holds for the whole area
- One cell that you go to by its name can be changed even if it is hidden

Rows that somebody hid by hand are changed with the others. Excel documents that it copies them along, and guides say the same about Google
Sheets. For pasting and deleting there was no documentation of both to go by, so every edit here treats them the same way. If a filter hides
such a row too, it is left alone.


## What is missing

- Pictures, links, and different looks inside of one cell
- Seeing where others are at the moment
- A formula whose result feeds its own input can show `#SPILL!` where opening the file again shows a value
- Columns can't be sorted from left to right
- Numbers are shown the American way, with a point and commas
- With a million filled cells, scrolling isn't always smooth. Most pictures come in time, and about one in four is late
- It was never opened in the real Excel, on a real phone, with a screen reader, or on a printer


## Tests

`node web/sheets/tests/run.mjs` runs all of them, two at a time. They need Node, and Brave or Chromium for those with a page. `office.mjs`
needs LibreOffice and uses a profile of its own.

| | |
| --- | --- |
| `engine.mjs` `speed.mjs` `office.mjs` | Results, how long they take, and LibreOffice |
| `regex.mjs` `pivot.mjs` `over.mjs` | Patterns, pivot tables, and what lies over the cells |
| `three.mjs` `newer.mjs` | Three people at once, and files of a later version |
| `book.mjs` `merge.mjs` `axis.mjs` | Random edits, undone, saved and merged, and small files made to cost a lot |
| `filter.mjs` `filtered.mjs` | Edits while a filter hides rows, each kind, at random and by key |
| `typing.mjs` `kept.mjs` | What becomes of `007`, long numbers and `1-2`, and what is said about it |
| `again.mjs` | A formula that goes down a column is read once, and that gives the same as reading each one |
| `xlsx.mjs` `left.mjs` | Excel files and CSV there and back, bad ones, and what is said to be left out |
| `grid.mjs` `open.mjs` `parts.mjs` `tools.mjs` `touch.mjs` `hands.mjs` | The page in a browser, by key, mouse and finger, and random commands |
