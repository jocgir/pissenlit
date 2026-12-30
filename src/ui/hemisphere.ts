// Which side of the equator this device is on, by its time zone: summer is not at the same time on both. It is asked of
// nobody and sent nowhere; a season chosen in the form says its months, so a wrong guess is seen.
const SOUTH = new RegExp(
  `^(${[
    'Australia/.*',
    'Antarctica/.*',
    'America/(Argentina/.*|Buenos_Aires|Catamarca|Cordoba|Jujuy|Mendoza|Rosario|Sao_Paulo|Araguaina|Bahia|Belem|Campo_Grande|Cuiaba|Eirunepe|Fortaleza|Maceio|Manaus|Noronha|Porto_Acre|Porto_Velho|Recife|Rio_Branco|Santarem|Santiago|Punta_Arenas|Coyhaique|Montevideo|Asuncion|La_Paz|Lima|Guayaquil)',
    'Brazil/.*',
    'Chile/.*',
    'NZ.*',
    'Africa/(Blantyre|Brazzaville|Bujumbura|Dar_es_Salaam|Gaborone|Harare|Johannesburg|Kigali|Kinshasa|Luanda|Lubumbashi|Lusaka|Maputo|Maseru|Mbabane|Windhoek)',
    'Indian/(Antananarivo|Chagos|Christmas|Cocos|Comoro|Kerguelen|Mahe|Mauritius|Mayotte|Reunion)',
    'Asia/(Dili|Jakarta|Jayapura|Makassar|Ujung_Pandang)',
    'Atlantic/(South_Georgia|St_Helena|Stanley)',
    'Pacific/(Apia|Auckland|Bougainville|Chatham|Easter|Efate|Fakaofo|Fiji|Funafuti|Gambier|Guadalcanal|Marquesas|Niue|Norfolk|Noumea|Pago_Pago|Pitcairn|Port_Moresby|Rarotonga|Samoa|Tahiti|Tongatapu|Wallis)',
  ].join('|')})$`,
);
export const isSouth = (zone: string): boolean => SOUTH.test(zone);
export const southern = (): boolean => isSouth(new Intl.DateTimeFormat().resolvedOptions().timeZone ?? '');
