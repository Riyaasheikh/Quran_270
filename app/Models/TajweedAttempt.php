<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class TajweedAttempt extends Model
{
    protected $fillable = ['user_id', 'surah_id', 'verse_key', 'score', 'result'];

    protected $casts = [
        'result' => 'array',
    ];
}