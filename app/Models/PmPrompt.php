<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PmPrompt extends Model
{
    protected $fillable = ['key', 'title', 'body', 'updated_by'];
}
